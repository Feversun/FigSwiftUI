// Figma to SwiftUI Plugin - Complete Version
// 支持：Auto Layout, Gradient, Blur, Shadow, Vector, Boolean Operations, Font 等所有属性

figma.showUI(__html__, { width: 400, height: 600 });

// 全局配置
let globalIconMode: 'pdf' | 'sf' = 'pdf';

// 全局上下文标记：是否正在处理 Component 定义内部
let isProcessingComponentDefinition = false;

// Component 缓存：用于识别和复用 Component
const componentCache = new Map<string, {
  componentId: string;
  componentName: string;
  structCode: string;
  instances: number;
  isComponentSet: boolean;
  variants: Map<string, ComponentNode>; // variantKey -> Component
  variantProperties: string[]; // ['State', 'Size']
}>();

figma.ui.onmessage = (msg) => {
  if (msg.type === 'generate') {
    const selection = figma.currentPage.selection;
    
    if (selection.length === 0) {
      figma.ui.postMessage({
        type: 'error',
        message: '❌ 请先选择一个或多个节点'
      });
      return;
    }

    // 设置 Icon 处理模式
    globalIconMode = msg.iconMode || 'pdf';

    try {
      const code = generateSwiftUICode(selection);
      figma.ui.postMessage({
        type: 'generated',
        code: code
      });
    } catch (error) {
      figma.ui.postMessage({
        type: 'error',
        message: `❌ 生成失败: ${error.message}`
      });
      console.error(error);
    }
  } else if (msg.type === 'generate-figma') {
    (async () => {
      try {
        console.log('Starting SwiftUI to Figma conversion...');
        const swiftUICode = msg.code;
        await generateFigmaFromSwiftUI(swiftUICode);
        console.log('Conversion completed successfully');
        figma.ui.postMessage({
          type: 'figma-generated'
        });
      } catch (error) {
        console.error('Conversion failed:', error);
        figma.ui.postMessage({
          type: 'figma-error',
          message: `❌ 生成失败: ${error.message || error.toString()}`
        });
      }
    })();
  }
};

// ==================== 主函数 ====================

function generateSwiftUICode(nodes: readonly SceneNode[]): string {
  // 清空所有缓存
  componentCache.clear();
  usedNames.clear();
  nodeNameMap.clear();
  
  const imports = new Set<string>(['SwiftUI']);
  const allStructs: string[] = [];
  const mainViewChildren: string[] = [];
  
  // 第一遍：深度遍历收集所有 Component 定义
  nodes.forEach(node => collectComponentsDeep(node));
  
  console.log(`Collected ${componentCache.size} components:`);
  componentCache.forEach((cache, id) => {
    console.log(`  - ${cache.componentName} (${cache.isComponentSet ? 'ComponentSet' : 'Component'})`);
  });
  
  // 第二遍：生成 Component 代码（不生成子节点的独立 struct）
  const generatingComponent = new Set<string>();
  
  componentCache.forEach((cache, componentId) => {
    try {
      const componentNode = figma.getNodeById(componentId) as ComponentNode | ComponentSetNode | null;
      if (componentNode) {
        // 标记正在生成 Component
        generatingComponent.add(componentId);
        
        const result = processComponentDefinition(componentNode, cache.componentName, 0);
        if (result && result.structs.length > 0) {
          // 对于 ComponentSet，可能有多个 struct（enum + view）
          cache.structCode = result.structs.join('\n\n');
        }
        
        generatingComponent.delete(componentId);
      }
    } catch (e) {
      console.error(`Error processing component ${cache.componentName}:`, e);
    }
  });
  
  // 第三遍：处理主视图
  nodes.forEach((node, index) => {
    const baseName = sanitizeName(node.name) || `Component${index}`;
    const componentName = getNodeName(node, baseName);
    const result = processNode(node, componentName, 0);
    if (result) {
      allStructs.push(...result.structs);
      mainViewChildren.push(`        ${componentName}()`);
      result.imports.forEach(imp => imports.add(imp));
    }
  });
  
  // 添加 Component 定义（只添加被使用的）
  const componentStructs: string[] = [];
  const componentNames = new Set<string>();
  
  componentCache.forEach((cache) => {
    if (cache.instances > 0 && cache.structCode) {
      componentStructs.push(cache.structCode);
      componentNames.add(cache.componentName);
    }
  });
  
  // 从 allStructs 中移除已经在 componentStructs 中的结构体
  const filteredStructs = allStructs.filter(struct => {
    // 提取 struct 名称
    const match = struct.match(/struct\s+(\w+)/);
    if (match) {
      const structName = match[1];
      return !componentNames.has(structName);
    }
    return true;
  });

  // 生成主视图
  let mainView = `struct ContentView: View {\n`;
  mainView += `    var body: some View {\n`;
  if (mainViewChildren.length === 1) {
    mainView += mainViewChildren[0] + '\n';
  } else {
    mainView += `        VStack(spacing: 0) {\n`;
    mainView += mainViewChildren.join('\n') + '\n';
    mainView += `        }\n`;
  }
  mainView += `    }\n`;
  mainView += `}\n`;

  const importsCode = Array.from(imports).map(imp => `import ${imp}`).join('\n');
  
  // 组织代码结构：Components -> Views -> Main View
  let finalCode = importsCode + '\n\n';
  
  if (componentStructs.length > 0) {
    finalCode += '// MARK: - Reusable Components\n\n';
    finalCode += componentStructs.join('\n\n') + '\n\n';
  }
  
  if (filteredStructs.length > 0) {
    finalCode += '// MARK: - Views\n\n';
    finalCode += filteredStructs.join('\n\n') + '\n\n';
  }
  
  finalCode += '// MARK: - Main View\n\n';
  finalCode += mainView;
  finalCode += '\n\n#Preview {\n    ContentView()\n}';
  
  return finalCode;
}

interface ProcessResult {
  structs: string[];
  imports: Set<string>;
}

// 名称去重缓存
const usedNames = new Set<string>();
// 节点 ID 到生成名称的映射
const nodeNameMap = new Map<string, string>();

// 清理名称
function sanitizeName(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^\d/, '_$&')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

// 获取唯一名称（避免重复）
function getUniqueName(baseName: string): string {
  if (!usedNames.has(baseName)) {
    usedNames.add(baseName);
    return baseName;
  }
  
  let counter = 1;
  let uniqueName = `${baseName}_${counter}`;
  while (usedNames.has(uniqueName)) {
    counter++;
    uniqueName = `${baseName}_${counter}`;
  }
  
  usedNames.add(uniqueName);
  return uniqueName;
}

// 为节点生成并缓存唯一名称
function getNodeName(node: SceneNode, baseName: string): string {
  const nodeId = node.id;
  
  // 如果已经生成过，直接返回
  if (nodeNameMap.has(nodeId)) {
    return nodeNameMap.get(nodeId)!;
  }
  
  // 生成新名称
  const uniqueName = getUniqueName(baseName);
  nodeNameMap.set(nodeId, uniqueName);
  return uniqueName;
}

// 深度遍历收集所有 Component 定义
function collectComponentsDeep(node: SceneNode) {
  // 检查是否是 Instance，如果是则收集其 mainComponent
  if (node.type === 'INSTANCE') {
    const instance = node as InstanceNode;
    const mainComponent = getComponentMainNode(instance);
    
    if (mainComponent) {
      // 检查是否是 ComponentSet 的 variant
      if (mainComponent.parent && mainComponent.parent.type === 'COMPONENT_SET') {
        const componentSet = mainComponent.parent as ComponentSetNode;
        collectComponentSet(componentSet);
        
        // 递归收集 ComponentSet 内所有 variants 的嵌套 instances
        componentSet.children.forEach(variant => {
          if (variant.type === 'COMPONENT') {
            collectComponentChildren(variant as ComponentNode);
          }
        });
      } else {
        // 单独的 Component
        collectSingleComponent(mainComponent);
        
        // 递归收集 Component 内部的嵌套 instances
        collectComponentChildren(mainComponent);
      }
    }
    
    // Instance 本身可能有被覆盖的子节点，也需要遍历
    if ('children' in instance) {
      instance.children.forEach(child => collectComponentsDeep(child));
    }
    return; // 已经处理完 Instance，不需要继续
  }
  
  // 检查是否是 Component Set
  if (node.type === 'COMPONENT_SET') {
    collectComponentSet(node);
    return; // ComponentSet 的子节点不继续遍历
  }
  
  // 检查是否是单独的 Component
  if (node.type === 'COMPONENT') {
    const isVariant = node.parent && node.parent.type === 'COMPONENT_SET';
    if (!isVariant) {
      collectSingleComponent(node);
    }
  }
  
  // 递归遍历子节点
  if ('children' in node) {
    node.children.forEach(child => collectComponentsDeep(child));
  }
}

// 递归收集 Component 定义内部的嵌套 instances
function collectComponentChildren(component: ComponentNode) {
  if ('children' in component) {
    component.children.forEach(child => {
      if (child.type === 'INSTANCE') {
        const instance = child as InstanceNode;
        const mainComponent = getComponentMainNode(instance);
        
        if (mainComponent) {
          if (mainComponent.parent && mainComponent.parent.type === 'COMPONENT_SET') {
            const componentSet = mainComponent.parent as ComponentSetNode;
            collectComponentSet(componentSet);
            
            // 递归收集
            componentSet.children.forEach(variant => {
              if (variant.type === 'COMPONENT') {
                collectComponentChildren(variant as ComponentNode);
              }
            });
          } else {
            collectSingleComponent(mainComponent);
            collectComponentChildren(mainComponent);
          }
        }
      } else if ('children' in child) {
        // 继续深度遍历其他容器节点
        collectComponentChildren(child as any);
      }
    });
  }
}

// 收集 ComponentSet
function collectComponentSet(node: ComponentSetNode) {
  const componentId = node.id;
  const componentName = sanitizeName(node.name);
  
  if (!componentCache.has(componentId)) {
    const variants = new Map<string, ComponentNode>();
    const variantProperties = new Set<string>();
    
    node.children.forEach(child => {
      if (child.type === 'COMPONENT') {
        const variantKey = getVariantKey(child as ComponentNode);
        variants.set(variantKey, child as ComponentNode);
        
        const props = (child as ComponentNode).variantProperties;
        if (props) {
          Object.keys(props).forEach(key => variantProperties.add(key));
        }
      }
    });
    
    componentCache.set(componentId, {
      componentId,
      componentName,
      structCode: '',
      instances: 0,
      isComponentSet: true,
      variants,
      variantProperties: Array.from(variantProperties)
    });
  }
}

// 收集单个 Component
function collectSingleComponent(node: ComponentNode) {
  const componentId = node.id;
  const componentName = sanitizeName(node.name);
  
  if (!componentCache.has(componentId)) {
    console.log(`  Collecting Component: ${componentName}`);
    componentCache.set(componentId, {
      componentId,
      componentName,
      structCode: '',
      instances: 0,
      isComponentSet: false,
      variants: new Map(),
      variantProperties: []
    });
  }
}

// 获取 Variant 的 key
function getVariantKey(component: ComponentNode): string {
  const props = component.variantProperties;
  if (!props) return 'default';
  
  return Object.entries(props)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join(',');
}

// 获取 Component 的主定义节点
function getComponentMainNode(instance: InstanceNode): ComponentNode | null {
  try {
    return instance.mainComponent;
  } catch (e) {
    return null;
  }
}

// ==================== 节点处理 ====================

// 检查是否是 Icon 节点
function isIconNode(node: SceneNode): boolean {
  const lowerName = node.name.toLowerCase();
  return lowerName.includes('icon') || lowerName.includes('Icon') || lowerName.includes('ICON');
}

function processNode(node: SceneNode, name: string, depth: number): ProcessResult | null {
  const imports = new Set<string>(['SwiftUI']);
  
  // 如果是 Icon 节点，使用 PDF 占位符
  if (isIconNode(node)) {
    return processIconPlaceholder(node, name, depth);
  }
  
  switch (node.type) {
    case 'FRAME':
      return processFrame(node as FrameNode, name, depth);
    
    case 'GROUP':
      return processGroup(node as GroupNode, name, depth);
    
    case 'RECTANGLE':
      return processRectangle(node as RectangleNode, name, depth);
    
    case 'ELLIPSE':
      return processEllipse(node as EllipseNode, name, depth);
    
    case 'TEXT':
      // TEXT 节点应该在父容器中被内联处理，不应该达到这里
      // 如果达到这里，说明是顶层 TEXT 节点，仍然需要生成 struct
      return processText(node as TextNode, name, depth);
    
    case 'VECTOR':
    case 'STAR':
    case 'POLYGON':
    case 'LINE':
      return processVectorNode(node as VectorNode, name, depth);
    
    case 'BOOLEAN_OPERATION':
      return processBooleanOperation(node as BooleanOperationNode, name, depth);
    
    case 'INSTANCE':
      return processInstance(node as InstanceNode, name, depth);
    
    case 'COMPONENT':
    case 'COMPONENT_SET':
      return processComponentDefinition(node as ComponentNode | ComponentSetNode, name, depth);
    
    default:
      console.log(`Unsupported node type: ${node.type}`);
      return null;
  }
}

// ==================== Frame 处理（支持 Auto Layout）====================

// 内联版本：直接内联渲染内容，不生成子 struct
function processFrameInline(node: FrameNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  
  // 生成视图代码
  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  
  if (node.children.length === 0) {
    // 空容器
    viewCode += `        Rectangle()\n`;
    viewCode += applyStyles(node, '            ');
  } else if (node.layoutMode === 'NONE') {
    // 绝对定位 - 使用 ZStack
    viewCode += `        ZStack(alignment: .topLeading) {\n`;
    node.children.forEach((child) => {
      viewCode += generateInlineView(child, node, '            ');
    });
    viewCode += `        }\n`;
    viewCode += `        .frame(width: ${node.width}, height: ${node.height})\n`;
    viewCode += applyStyles(node, '        ');
  } else {
    // Auto Layout
    const stack = node.layoutMode === 'HORIZONTAL' ? 'HStack' : 'VStack';
    const spacing = node.itemSpacing || 0;
    const alignment = getAlignment(node);
    
    viewCode += `        ${stack}(alignment: ${alignment}, spacing: ${spacing}) {\n`;
    node.children.forEach((child) => {
      viewCode += generateInlineView(child, node, '            ');
    });
    viewCode += `        }\n`;
    viewCode += applyPadding(node, '        ');
    viewCode += applyFrameConstraints(node, '        ');
    viewCode += applyStyles(node, '        ');
  }
  
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return {
    structs: [viewCode],
    imports
  };
}

// 生成内联视图（不创建独立 struct）
function generateInlineView(node: SceneNode, parent: SceneNode, indent: string): string {
  let code = '';
  
  if (node.type === 'RECTANGLE') {
    const rect = node as RectangleNode;
    const cornerRadius = typeof rect.cornerRadius === 'number' ? rect.cornerRadius : 0;
    
    if (cornerRadius > 0) {
      code += `${indent}RoundedRectangle(cornerRadius: ${cornerRadius})\n`;
    } else {
      code += `${indent}Rectangle()\n`;
    }
    code += `${indent}    .frame(width: ${rect.width}, height: ${rect.height})\n`;
    code += applyStyles(rect, `${indent}    `);
    
  } else if (node.type === 'ELLIPSE') {
    const ellipse = node as EllipseNode;
    if (ellipse.width === ellipse.height) {
      code += `${indent}Circle()\n`;
    } else {
      code += `${indent}Ellipse()\n`;
    }
    code += `${indent}    .frame(width: ${ellipse.width}, height: ${ellipse.height})\n`;
    code += applyStyles(ellipse, `${indent}    `);
    
  } else if (node.type === 'TEXT') {
    const textNode = node as TextNode;
    const text = textNode.characters.replace(/"/g, '\\"').replace(/\n/g, '\\n');
    code += `${indent}Text("${text}")\n`;
    
    // 字体
    const fontSize = (typeof textNode.fontSize === 'number' ? textNode.fontSize : 16);
    const fontName = (typeof textNode.fontName === 'object' ? textNode.fontName : { family: 'System', style: 'Regular' });
    
    if (fontName.family === 'Inter' || fontName.family === 'SF Pro' || fontName.family.includes('System')) {
      const weight = getFontWeight(fontName.style);
      code += `${indent}    .font(.system(size: ${fontSize}, weight: ${weight}))\n`;
    } else {
      code += `${indent}    .font(.custom("${fontName.family}", size: ${fontSize}))\n`;
    }
    
    // 文本对齐
    if (textNode.textAlignHorizontal !== 'LEFT') {
      const alignment = textNode.textAlignHorizontal === 'CENTER' ? 'center' : 
                        textNode.textAlignHorizontal === 'RIGHT' ? 'trailing' : 'leading';
      code += `${indent}    .multilineTextAlignment(.${alignment})\n`;
    }
    
    // 应用文本样式（颜色、装饰等）
    code += applyTextStyles(textNode, `${indent}    `);
    
  } else if (node.type === 'INSTANCE') {
    // Instance 引用 Component
    const instance = node as InstanceNode;
    const mainComponent = getComponentMainNode(instance);
    if (mainComponent) {
      let componentId = mainComponent.id;
      let cache = componentCache.get(componentId);
      if (!cache && mainComponent.parent && mainComponent.parent.type === 'COMPONENT_SET') {
        componentId = mainComponent.parent.id;
        cache = componentCache.get(componentId);
      }
      if (cache) {
        cache.instances++;
        
        // 如果是 ComponentSet，传递 variant 参数
        if (cache.isComponentSet && mainComponent.variantProperties) {
          const params: string[] = [];
          cache.variantProperties.forEach((propName: string) => {
            const value = mainComponent.variantProperties?.[propName];
            if (value) {
              const cleanPropName = sanitizeName(propName).toLowerCase();
              const caseName = sanitizeName(value.toLowerCase());
              params.push(`${cleanPropName}: .${caseName}`);
            }
          });
          
          if (params.length > 0) {
            code += `${indent}${cache.componentName}(${params.join(', ')})\n`;
          } else {
            code += `${indent}${cache.componentName}()\n`;
          }
        } else {
          code += `${indent}${cache.componentName}()\n`;
        }
        
        // 应用 Instance 的布局约束覆盖（Fill Container 等）
        code += applyInstanceLayoutConstraints(instance, parent as FrameNode, `${indent}    `);
      }
    }
  } else if (node.type === 'FRAME') {
    // Frame 内联处理
    const frame = node as FrameNode;
    if (frame.children.length === 0) {
      // 空 Frame
      code += `${indent}Rectangle()\n`;
      code += `${indent}    .frame(width: ${frame.width}, height: ${frame.height})\n`;
      code += applyStyles(frame, `${indent}    `);
    } else if (frame.layoutMode === 'NONE') {
      // 绝对定位
      code += `${indent}ZStack(alignment: .topLeading) {\n`;
      frame.children.forEach(child => {
        code += generateInlineView(child, frame, `${indent}    `);
      });
      code += `${indent}}\n`;
      code += `${indent}    .frame(width: ${frame.width}, height: ${frame.height})\n`;
      code += applyStyles(frame, `${indent}    `);
    } else {
      // Auto Layout
      const stack = frame.layoutMode === 'HORIZONTAL' ? 'HStack' : 'VStack';
      const spacing = frame.itemSpacing || 0;
      const alignment = frame.layoutMode === 'HORIZONTAL' ? '.top' : '.leading';
      
      code += `${indent}${stack}(alignment: ${alignment}, spacing: ${spacing}) {\n`;
      frame.children.forEach(child => {
        code += generateInlineView(child, frame, `${indent}    `);
      });
      code += `${indent}}\n`;
      code += applyStyles(frame, `${indent}    `);
    }
  } else {
    // 其他类型，用 Rectangle 占位
    code += `${indent}Rectangle() // TODO: ${node.type}\n`;
    code += `${indent}    .frame(width: ${node.width}, height: ${node.height})\n`;
  }
  
  // 如果是绝对定位，添加 offset
  if (parent.type === 'FRAME' && (parent as FrameNode).layoutMode === 'NONE') {
    code += `${indent}    .offset(x: ${node.x}, y: ${node.y})\n`;
  }
  
  return code;
}

function processFrame(node: FrameNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  const childStructs: string[] = [];
  const childViews: string[] = [];
  
  // 处理子节点
  node.children.forEach((child, index) => {
    // TEXT 节点直接内联，不生成独立 struct
    if (child.type === 'TEXT') {
      const inlineCode = generateInlineView(child, node, '            ');
      // 保持第一行的缩进，去掉末尾空白
      const lines = inlineCode.split('\n');
      childViews.push(lines.map(line => line.replace(/\s+$/, '')).join('\n'));
      return; // 跳过后续处理
    }
    
    // INSTANCE 节点也直接内联
    if (child.type === 'INSTANCE') {
      const inlineCode = generateInlineView(child, node, '            ');
      // 保持缩进
      const lines = inlineCode.split('\n');
      childViews.push(lines.map(line => line.replace(/\s+$/, '')).join('\n'));
      return; // 跳过后续处理
    }
    
    const baseName = sanitizeName(child.name) || `${name}_Child${index}`;
    const childName = getNodeName(child, baseName);
    const result = processNode(child, childName, depth + 1);
    if (result) {
      childStructs.push(...result.structs);
      result.imports.forEach(imp => imports.add(imp));
      
      // 根据是否有 Auto Layout 决定如何排列子元素
      if (node.layoutMode === 'NONE') {
        // 绝对定位
        childViews.push(`            ${childName}()\n                .offset(x: ${child.x}, y: ${child.y})`);
      } else {
        // Auto Layout
        childViews.push(`            ${childName}()`);
      }
    }
  });

  // 生成视图代码
  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  
  if (node.children.length === 0) {
    // 空容器
    viewCode += `        Rectangle()\n`;
    viewCode += applyStyles(node, '            ');
  } else if (node.layoutMode === 'NONE') {
    // 绝对定位 - 使用 ZStack
    viewCode += `        ZStack(alignment: .topLeading) {\n`;
    viewCode += childViews.join('\n') + '\n';
    viewCode += `        }\n`;
    viewCode += `        .frame(width: ${node.width}, height: ${node.height})\n`;
    viewCode += applyStyles(node, '        ');
  } else {
    // Auto Layout
    const stack = node.layoutMode === 'HORIZONTAL' ? 'HStack' : 'VStack';
    const spacing = node.itemSpacing || 0;
    const alignment = getAlignment(node);
    
    viewCode += `        ${stack}(alignment: ${alignment}, spacing: ${spacing}) {\n`;
    viewCode += childViews.join('\n') + '\n';
    viewCode += `        }\n`;
    viewCode += applyPadding(node, '        ');
    viewCode += applyFrameConstraints(node, '        ');
    viewCode += applyStyles(node, '        ');
  }
  
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return {
    structs: [...childStructs, viewCode],
    imports
  };
}

// ==================== Group 处理 ====================

function processGroup(node: GroupNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  const childStructs: string[] = [];
  const childViews: string[] = [];
  
  node.children.forEach((child, index) => {
    // TEXT 节点直接内联，不生成独立 struct
    if (child.type === 'TEXT') {
      let inlineCode = generateInlineView(child, node, '            ');
      // Group 需要调整 offset
      const lines = inlineCode.split('\n');
      inlineCode = lines.map(line => line.replace(/\s+$/, '')).join('\n').replace(/\s+$/, '');
      if (!inlineCode.includes('.offset')) {
        inlineCode += `\n                .offset(x: ${child.x - node.x}, y: ${child.y - node.y})`;
      }
      childViews.push(inlineCode);
      return; // 跳过后续处理
    }
    
    // INSTANCE 节点也直接内联
    if (child.type === 'INSTANCE') {
      let inlineCode = generateInlineView(child, node, '            ');
      const lines = inlineCode.split('\n');
      inlineCode = lines.map(line => line.replace(/\s+$/, '')).join('\n').replace(/\s+$/, '');
      if (!inlineCode.includes('.offset')) {
        inlineCode += `\n                .offset(x: ${child.x - node.x}, y: ${child.y - node.y})`;
      }
      childViews.push(inlineCode);
      return;
    }
    
    const baseName = sanitizeName(child.name) || `${name}_Child${index}`;
    const childName = getNodeName(child, baseName);
    const result = processNode(child, childName, depth + 1);
    if (result) {
      childStructs.push(...result.structs);
      result.imports.forEach(imp => imports.add(imp));
      childViews.push(`            ${childName}()\n                .offset(x: ${child.x - node.x}, y: ${child.y - node.y})`);
    }
  });

  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  viewCode += `        ZStack(alignment: .topLeading) {\n`;
  viewCode += childViews.join('\n') + '\n';
  viewCode += `        }\n`;
  viewCode += `        .frame(width: ${node.width}, height: ${node.height})\n`;
  viewCode += applyStyles(node, '        ');
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return {
    structs: [...childStructs, viewCode],
    imports
  };
}

// ==================== Rectangle 处理 ====================

function processRectangle(node: RectangleNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  
  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  
  // 检查是否有圆角
  const cornerRadius = typeof node.cornerRadius === 'number' ? node.cornerRadius : 0;
  if (cornerRadius > 0) {
    viewCode += `        RoundedRectangle(cornerRadius: ${cornerRadius})\n`;
  } else {
    viewCode += `        Rectangle()\n`;
  }
  
  viewCode += `            .frame(width: ${node.width}, height: ${node.height})\n`;
  viewCode += applyStyles(node, '            ');
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return { structs: [viewCode], imports };
}

// ==================== Ellipse 处理 ====================

function processEllipse(node: EllipseNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  
  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  
  if (node.width === node.height) {
    viewCode += `        Circle()\n`;
  } else {
    viewCode += `        Ellipse()\n`;
  }
  
  viewCode += `            .frame(width: ${node.width}, height: ${node.height})\n`;
  viewCode += applyStyles(node, '            ');
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return { structs: [viewCode], imports };
}

// ==================== Text 处理（完整字体支持）====================

function processText(node: TextNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  const text = node.characters.replace(/"/g, '\\"').replace(/\n/g, '\\n');
  
  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  viewCode += `        Text("${text}")\n`;
  
  // 字体
  const fontSize = (typeof node.fontSize === 'number' ? node.fontSize : 16);
  const fontName = (typeof node.fontName === 'object' ? node.fontName : { family: 'System', style: 'Regular' });
  
  if (fontName.family === 'Inter' || fontName.family === 'SF Pro' || fontName.family.includes('System')) {
    const weight = getFontWeight(fontName.style);
    viewCode += `            .font(.system(size: ${fontSize}, weight: ${weight}))\n`;
  } else {
    viewCode += `            .font(.custom("${fontName.family}", size: ${fontSize}))\n`;
  }
  
  // 文本对齐
  if (node.textAlignHorizontal !== 'LEFT') {
    const alignment = node.textAlignHorizontal === 'CENTER' ? 'center' : 
                      node.textAlignHorizontal === 'RIGHT' ? 'trailing' : 'leading';
    viewCode += `            .multilineTextAlignment(.${alignment})\n`;
  }
  
  // 行高
  if (node.lineHeight && typeof node.lineHeight === 'object' && node.lineHeight.unit === 'PIXELS') {
    const lineSpacing = node.lineHeight.value - fontSize;
    if (lineSpacing > 0) {
      viewCode += `            .lineSpacing(${lineSpacing.toFixed(1)})\n`;
    }
  }
  
  // 字符间距
  if (node.letterSpacing && typeof node.letterSpacing === 'object' && node.letterSpacing.value !== 0) {
    viewCode += `            .tracking(${node.letterSpacing.value})\n`;
  }
  
  viewCode += applyTextStyles(node, '            ');
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return { structs: [viewCode], imports };
}

// ==================== Vector 节点处理 ====================

function processVectorNode(node: VectorNode | StarNode | PolygonNode | LineNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  
  let shapeCode = `struct ${name}Shape: Shape {\n`;
  shapeCode += `    func path(in rect: CGRect) -> Path {\n`;
  shapeCode += `        var path = Path()\n`;
  shapeCode += `        let scaleX = rect.width / ${node.width}\n`;
  shapeCode += `        let scaleY = rect.height / ${node.height}\n\n`;

  if ('vectorPaths' in node && node.vectorPaths && node.vectorPaths.length > 0) {
    node.vectorPaths.forEach((vectorPath, index) => {
      shapeCode += `        // Vector path ${index}\n`;
      shapeCode += convertVectorPathToSwiftUI(vectorPath, 0, 0, true);
    });
  } else {
    // 如果没有 vectorPaths，根据类型生成默认形状
    if (node.type === 'STAR') {
      shapeCode += generateStarPath(node);
    } else if (node.type === 'POLYGON') {
      shapeCode += generatePolygonPath(node);
    } else if (node.type === 'LINE') {
      shapeCode += generateLinePath(node);
    }
  }

  shapeCode += `\n        return path\n`;
  shapeCode += `    }\n`;
  shapeCode += `}\n\n`;

  // 生成 View
  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  viewCode += `        ${name}Shape()\n`;
  viewCode += `            .frame(width: ${node.width}, height: ${node.height})\n`;
  viewCode += applyStyles(node, '            ');
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return {
    structs: [shapeCode, viewCode],
    imports
  };
}

// ==================== Boolean Operation 处理 ====================

function processBooleanOperation(node: BooleanOperationNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  const children = node.children;
  
  if (children.length === 0) {
    throw new Error('Boolean operation has no children');
  }

  let shapeCode = `struct ${name}Shape: Shape {\n`;
  shapeCode += `    func path(in rect: CGRect) -> Path {\n`;
  shapeCode += `        var path = Path()\n\n`;

  switch (node.booleanOperation) {
    case 'UNION':
      shapeCode += `        // Union: 合并所有子路径\n`;
      children.forEach((child, i) => {
        shapeCode += generateChildPath(child, i, node);
      });
      break;
    
    case 'SUBTRACT':
      shapeCode += `        // Subtract: 第一个路径减去其他路径\n`;
      if (children.length > 0) {
        shapeCode += generateChildPath(children[0], 0, node);
        shapeCode += `\n        // 注意: SwiftUI 需要使用填充规则实现减法\n`;
        for (let i = 1; i < children.length; i++) {
          shapeCode += generateChildPath(children[i], i, node);
        }
      }
      break;
    
    case 'INTERSECT':
      shapeCode += `        // Intersect: 路径交集\n`;
      children.forEach((child, i) => {
        shapeCode += generateChildPath(child, i, node);
      });
      break;
    
    case 'EXCLUDE':
      shapeCode += `        // Exclude: 异或运算\n`;
      children.forEach((child, i) => {
        shapeCode += generateChildPath(child, i, node);
      });
      break;
  }

  shapeCode += `\n        return path\n`;
  shapeCode += `    }\n`;
  shapeCode += `}\n\n`;

  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  viewCode += `        ${name}Shape()\n`;
  
  // 对于 SUBTRACT 和 EXCLUDE，需要使用 evenOdd 填充规则
  const needsEOFill = node.booleanOperation === 'SUBTRACT' || node.booleanOperation === 'EXCLUDE';
  
  if (needsEOFill) {
    // 先应用填充规则，再应用 frame
    const fillStyles = applyStyles(node, '            ');
    if (fillStyles.includes('.fill(')) {
      // 替换 .fill() 为带 eoFill 的版本
      const modifiedFill = fillStyles.replace(/\.fill\(([^)]+)\)/, '.fill($1, style: FillStyle(eoFill: true))');
      viewCode += modifiedFill;
    } else {
      viewCode += fillStyles;
    }
    viewCode += `            .frame(width: ${node.width}, height: ${node.height})\n`;
  } else {
    viewCode += `            .frame(width: ${node.width}, height: ${node.height})\n`;
    viewCode += applyStyles(node, '            ');
  }
  
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return {
    structs: [shapeCode, viewCode],
    imports
  };
}

// ==================== Component Definition 处理 ====================

function processComponentDefinition(node: ComponentNode | ComponentSetNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  const componentId = node.id;
  const cache = componentCache.get(componentId);
  
  // 确保 Component 名称唯一
  const componentName = getUniqueName(name);
  
  if (node.type === 'COMPONENT_SET' && cache && cache.isComponentSet) {
    // ComponentSet: 生成带参数的 View
    return processComponentSet(node, componentName, cache, depth);
  } else {
    // 普通 Component: 使用内联处理，不生成子节点的独立 struct
    isProcessingComponentDefinition = true; // 标记开始处理 Component
    
    let result: ProcessResult;
    if ('children' in node && node.children.length > 0) {
      // 使用 processFrameInline 确保所有子节点都内联
      result = processFrameInline(node as any, componentName, depth);
    } else {
      result = processRectangle(node as any, componentName, depth);
    }
    
    isProcessingComponentDefinition = false; // 标记结束
    
    // Component 定义时，只返回主 struct，不返回子 structs
    if (result && result.structs.length > 0) {
      return {
        structs: [result.structs[result.structs.length - 1]], // 只返回最后一个（主 struct）
        imports: result.imports
      };
    }
    return result || { structs: [], imports };
  }
}

// 处理 Component Set（带 Variants）
function processComponentSet(node: ComponentSetNode, name: string, cache: any, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  const allStructs: string[] = [];
  
  // 生成 Enum 类型
  const enumStructs: string[] = [];
  cache.variantProperties.forEach((propName: string) => {
    const values = new Set<string>();
    cache.variants.forEach((variant: ComponentNode) => {
      const props = variant.variantProperties;
      if (props && props[propName]) {
        values.add(props[propName]);
      }
    });
    
    if (values.size > 0) {
      const enumName = `${name}${sanitizeName(propName)}`;
      let enumCode = `enum ${enumName}: String {\n`;
      Array.from(values).forEach(value => {
        const caseName = sanitizeName(value.toLowerCase());
        enumCode += `    case ${caseName} = "${value}"\n`;
      });
      enumCode += `}\n`;
      enumStructs.push(enumCode);
    }
  });
  
  // 生成主 View 结构体
  let viewCode = `struct ${name}: View {\n`;
  
  // 添加参数
  cache.variantProperties.forEach((propName: string, index: number) => {
    const cleanPropName = sanitizeName(propName);
    const enumName = `${name}${cleanPropName}`;
    const firstVariant = Array.from(cache.variants.values())[0] as ComponentNode;
    const defaultValue = firstVariant?.variantProperties?.[propName] || 'default';
    const defaultCase = sanitizeName(defaultValue.toLowerCase());
    viewCode += `    var ${cleanPropName.toLowerCase()}: ${enumName} = .${defaultCase}\n`;
  });
  
  viewCode += `\n    var body: some View {\n`;
  
  // 如果只有 1-2 个 variants，使用 if-else
  if (cache.variants.size <= 2) {
    let first = true;
    cache.variants.forEach((variant: ComponentNode, key: string) => {
      const condition = buildVariantCondition(variant, cache.variantProperties, name);
      
      if (first) {
        viewCode += `        if ${condition} {\n`;
        first = false;
      } else {
        viewCode += `        } else {\n`;
      }
      
      viewCode += `            // Variant: ${key}\n`;
      // 渲染 variant 的实际内容，使用完整的布局结构
      if ('children' in variant && variant.children.length > 0) {
        const variantNode = variant as any;
        
        // 检查是否有 Auto Layout
        if (variantNode.layoutMode && variantNode.layoutMode !== 'NONE') {
          const stack = variantNode.layoutMode === 'HORIZONTAL' ? 'HStack' : 'VStack';
          const spacing = variantNode.itemSpacing || 0;
          const alignment = variantNode.layoutMode === 'HORIZONTAL' ? '.top' : '.leading';
          
          viewCode += `            ${stack}(alignment: ${alignment}, spacing: ${spacing}) {\n`;
          variantNode.children.forEach((child: any) => {
            viewCode += generateInlineView(child, variantNode, '                ');
          });
          viewCode += `            }\n`;
          // 应用 variant Frame 的样式（包括渐变填充）
          viewCode += applyPadding(variantNode, '            ');
          viewCode += applyFrameConstraints(variantNode, '            ');
          viewCode += applyStyles(variantNode, '            ');
        } else {
          // 绝对定位
          viewCode += `            ZStack(alignment: .topLeading) {\n`;
          variantNode.children.forEach((child: any) => {
            viewCode += generateInlineView(child, variantNode, '                ');
          });
          viewCode += `            }\n`;
          viewCode += `            .frame(width: ${variant.width}, height: ${variant.height})\n`;
          // 应用 variant Frame 的样式（包括渐变填充）
          viewCode += applyStyles(variantNode, '            ');
        }
      } else {
        viewCode += `            Rectangle()\n`;
        viewCode += `                .frame(width: ${variant.width}, height: ${variant.height})\n`;
      }
    });
    viewCode += `        }\n`;
  } else {
    // 多个 variants，使用 Group + switch
    viewCode += `        Group {\n`;
    viewCode += `            // TODO: 根据 variant 参数渲染不同样式\n`;
    viewCode += `            Rectangle()\n`;
    viewCode += `        }\n`;
  }
  
  viewCode += `    }\n`;
  viewCode += `}\n`;
  
  allStructs.push(...enumStructs, viewCode);
  
  return { structs: allStructs, imports };
}

// 构建 variant 条件
function buildVariantCondition(variant: ComponentNode, propNames: string[], componentName: string): string {
  const props = variant.variantProperties;
  if (!props) return 'true';
  
  const conditions: string[] = [];
  propNames.forEach(propName => {
    if (props[propName]) {
      const cleanPropName = sanitizeName(propName).toLowerCase();
      const value = sanitizeName(props[propName].toLowerCase());
      conditions.push(`${cleanPropName} == .${value}`);
    }
  });
  
  return conditions.join(' && ') || 'true';
}

// ==================== Instance 处理（复用 Component） ====================

function processInstance(node: InstanceNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  const mainComponent = getComponentMainNode(node);
  
  if (mainComponent) {
    // 先查找父 ComponentSet
    let componentId = mainComponent.id;
    let cache = componentCache.get(componentId);
    
    // 如果主 component 没有在缓存，可能是 ComponentSet 的子 component
    if (!cache && mainComponent.parent && mainComponent.parent.type === 'COMPONENT_SET') {
      componentId = mainComponent.parent.id;
      cache = componentCache.get(componentId);
    }
    
    if (cache) {
      // 复用已定义的 Component
      cache.instances++;
      
      // 直接返回 null，不生成 wrapper struct
      // Instance 将在父容器中直接内联引用
      return null;
    }
  }
  
  // 如果找不到 component 定义，当作普通 frame 处理
  if ('children' in node && node.children.length > 0) {
    return processFrame(node as any, name, depth);
  }
  return processRectangle(node as any, name, depth);
}

// ==================== Icon 占位符处理 ====================

function processIconPlaceholder(node: SceneNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  
  if (globalIconMode === 'sf') {
    // SF Symbol 模式
    return processIconAsSFSymbol(node, name, depth);
  } else {
    // PDF 模式
    return processIconAsPDF(node, name, depth);
  }
}

// PDF 模式
function processIconAsPDF(node: SceneNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  const iconFileName = sanitizeName(node.name).toLowerCase();
  
  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  viewCode += `        // TODO: 将 "${iconFileName}.pdf" 添加到 Assets.xcassets\n`;
  viewCode += `        Image("${iconFileName}")\n`;
  viewCode += `            .resizable()\n`;
  viewCode += `            .aspectRatio(contentMode: .fit)\n`;
  viewCode += `            .frame(width: ${node.width}, height: ${node.height})\n`;
  
  if ('opacity' in node && node.opacity !== undefined && node.opacity < 1) {
    viewCode += `            .opacity(${node.opacity.toFixed(2)})\n`;
  }
  
  if ('fills' in node && node.fills && Array.isArray(node.fills) && node.fills.length > 0) {
    const fill = node.fills[0];
    if (fill.visible !== false && fill.type === 'SOLID') {
      const color = rgbToSwiftUI(fill.color, fill.opacity);
      viewCode += `            .renderingMode(.template)\n`;
      viewCode += `            .foregroundColor(${color})\n`;
    }
  }
  
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return { structs: [viewCode], imports };
}

// SF Symbol 模式
function processIconAsSFSymbol(node: SceneNode, name: string, depth: number): ProcessResult {
  const imports = new Set<string>(['SwiftUI']);
  
  // 从名称推测 SF Symbol
  const sfSymbolName = inferSFSymbolName(node.name);
  
  // 根据尺寸计算合适的字体大小
  const iconSize = Math.min(node.width, node.height);
  const fontSize = iconSize * 0.7; // SF Symbol 通常比 frame 略小
  
  let viewCode = `struct ${name}: View {\n`;
  viewCode += `    var body: some View {\n`;
  viewCode += `        Image(systemName: "${sfSymbolName}")\n`;
  viewCode += `            .font(.system(size: ${fontSize.toFixed(1)}))\n`;
  viewCode += `            .frame(width: ${node.width}, height: ${node.height})\n`;
  
  // 应用颜色
  if ('fills' in node && node.fills && Array.isArray(node.fills) && node.fills.length > 0) {
    const fill = node.fills[0];
    if (fill.visible !== false && fill.type === 'SOLID') {
      const color = rgbToSwiftUI(fill.color, fill.opacity);
      viewCode += `            .foregroundColor(${color})\n`;
    }
  }
  
  // 应用透明度
  if ('opacity' in node && node.opacity !== undefined && node.opacity < 1) {
    viewCode += `            .opacity(${node.opacity.toFixed(2)})\n`;
  }
  
  viewCode += `    }\n`;
  viewCode += `}\n`;

  return { structs: [viewCode], imports };
}

// 从名称推测 SF Symbol 名称
function inferSFSymbolName(nodeName: string): string {
  const lowerName = nodeName.toLowerCase().replace(/[_\s-]+/g, '.');
  
  // 常见 icon 名称映射
  const symbolMap: { [key: string]: string } = {
    'home': 'house',
    'user': 'person',
    'profile': 'person.circle',
    'settings': 'gearshape',
    'setting': 'gearshape',
    'search': 'magnifyingglass',
    'add': 'plus',
    'plus': 'plus',
    'minus': 'minus',
    'delete': 'trash',
    'trash': 'trash',
    'edit': 'pencil',
    'pencil': 'pencil',
    'close': 'xmark',
    'x': 'xmark',
    'check': 'checkmark',
    'checkmark': 'checkmark',
    'heart': 'heart',
    'star': 'star',
    'favorite': 'star',
    'bookmark': 'bookmark',
    'share': 'square.and.arrow.up',
    'download': 'arrow.down.circle',
    'upload': 'arrow.up.circle',
    'camera': 'camera',
    'photo': 'photo',
    'image': 'photo',
    'video': 'video',
    'play': 'play',
    'pause': 'pause',
    'stop': 'stop',
    'forward': 'forward',
    'backward': 'backward',
    'next': 'forward',
    'previous': 'backward',
    'prev': 'backward',
    'volume': 'speaker.wave.2',
    'sound': 'speaker.wave.2',
    'mute': 'speaker.slash',
    'bell': 'bell',
    'notification': 'bell',
    'message': 'message',
    'chat': 'message',
    'mail': 'envelope',
    'email': 'envelope',
    'phone': 'phone',
    'call': 'phone',
    'location': 'location',
    'map': 'map',
    'pin': 'mappin',
    'calendar': 'calendar',
    'clock': 'clock',
    'time': 'clock',
    'folder': 'folder',
    'file': 'doc',
    'document': 'doc',
    'link': 'link',
    'info': 'info.circle',
    'help': 'questionmark.circle',
    'question': 'questionmark.circle',
    'warning': 'exclamationmark.triangle',
    'error': 'exclamationmark.circle',
    'success': 'checkmark.circle',
    'lock': 'lock',
    'unlock': 'lock.open',
    'eye': 'eye',
    'hide': 'eye.slash',
    'show': 'eye',
    'filter': 'line.3.horizontal.decrease.circle',
    'sort': 'arrow.up.arrow.down',
    'menu': 'line.3.horizontal',
    'more': 'ellipsis',
    'dots': 'ellipsis',
    'grid': 'square.grid.2x2',
    'list': 'list.bullet',
    'refresh': 'arrow.clockwise',
    'reload': 'arrow.clockwise',
    'back': 'chevron.left',
    'forward.arrow': 'chevron.right',
    'up': 'chevron.up',
    'down': 'chevron.down',
    'left': 'chevron.left',
    'right': 'chevron.right',
    'arrow.up': 'arrow.up',
    'arrow.down': 'arrow.down',
    'arrow.left': 'arrow.left',
    'arrow.right': 'arrow.right',
  };
  
  // 尝试匹配
  for (const [key, symbol] of Object.entries(symbolMap)) {
    if (lowerName.includes(key)) {
      return symbol;
    }
  }
  
  // 如果没有匹配，返回清理后的名称或默认 icon
  const cleaned = lowerName.replace(/icon/g, '').replace(/^\.+|\.+$/g, '').trim();
  return cleaned || 'circle';
}

// ==================== 样式应用函数 ====================

function applyStyles(node: any, indent: string): string {
  let styles = '';
  
  // Fill（支持纯色、渐变、图片）
  if (node.fills && Array.isArray(node.fills) && node.fills.length > 0) {
    const fill = node.fills[0];
    if (fill.visible !== false) {
      if (fill.type === 'SOLID') {
        const color = rgbToSwiftUI(fill.color, fill.opacity);
        styles += `${indent}.fill(${color})\n`;
      } else if (fill.type === 'GRADIENT_LINEAR' || fill.type === 'GRADIENT_RADIAL' || fill.type === 'GRADIENT_ANGULAR') {
        styles += generateGradient(fill, indent);
      } else if (fill.type === 'IMAGE') {
        styles += `${indent}// TODO: 图片填充需要导出图片资源\n`;
      }
    }
  }
  
  // Stroke
  if (node.strokes && Array.isArray(node.strokes) && node.strokes.length > 0) {
    const stroke = node.strokes[0];
    if (stroke.visible !== false && stroke.type === 'SOLID') {
      const color = rgbToSwiftUI(stroke.color, stroke.opacity);
      const width = node.strokeWeight || 1;
      styles += `${indent}.stroke(${color}, lineWidth: ${width})\n`;
    }
  }
  
  // Shadow（支持多个阴影）
  if (node.effects && Array.isArray(node.effects)) {
    node.effects.forEach((effect: Effect) => {
      if (effect.visible !== false) {
        if (effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW') {
          const shadowColor = rgbToSwiftUI(effect.color, effect.color.a || 1);
          const radius = effect.radius || 0;
          const offsetX = effect.offset?.x || 0;
          const offsetY = effect.offset?.y || 0;
          styles += `${indent}.shadow(color: ${shadowColor}, radius: ${radius}, x: ${offsetX}, y: ${offsetY})\n`;
        } else if (effect.type === 'LAYER_BLUR') {
          styles += `${indent}.blur(radius: ${effect.radius || 0})\n`;
        } else if (effect.type === 'BACKGROUND_BLUR') {
          styles += `${indent}// Background blur 需要使用 .background 的 Material\n`;
        }
      }
    });
  }
  
  // Opacity
  if (node.opacity !== undefined && node.opacity < 1) {
    styles += `${indent}.opacity(${node.opacity.toFixed(2)})\n`;
  }
  
  // Clip content
  if (node.clipsContent) {
    styles += `${indent}.clipped()\n`;
  }
  
  // Border radius (for specific corners)
  if (node.cornerRadius && node.cornerRadius > 0) {
    styles += `${indent}.cornerRadius(${node.cornerRadius})\n`;
  }
  
  return styles;
}

function applyTextStyles(node: TextNode, indent: string): string {
  let styles = '';
  
  // 文本颜色
  if (node.fills && Array.isArray(node.fills) && node.fills.length > 0) {
    const fill = node.fills[0];
    if (fill.visible !== false && fill.type === 'SOLID') {
      const color = rgbToSwiftUI(fill.color, fill.opacity);
      styles += `${indent}.foregroundColor(${color})\n`;
    }
  }
  
  // 文本装饰
  if (node.textDecoration === 'UNDERLINE') {
    styles += `${indent}.underline()\n`;
  } else if (node.textDecoration === 'STRIKETHROUGH') {
    styles += `${indent}.strikethrough()\n`;
  }
  
  // Opacity
  if (node.opacity !== undefined && node.opacity < 1) {
    styles += `${indent}.opacity(${node.opacity.toFixed(2)})\n`;
  }
  
  return styles;
}

function applyPadding(node: FrameNode, indent: string): string {
  if (node.paddingLeft || node.paddingRight || node.paddingTop || node.paddingBottom) {
    const top = node.paddingTop || 0;
    const leading = node.paddingLeft || 0;
    const bottom = node.paddingBottom || 0;
    const trailing = node.paddingRight || 0;
    
    if (top === leading && leading === bottom && bottom === trailing) {
      return `${indent}.padding(${top})\n`;
    } else {
      return `${indent}.padding(EdgeInsets(top: ${top}, leading: ${leading}, bottom: ${bottom}, trailing: ${trailing}))\n`;
    }
  }
  return '';
}

function applyFrameConstraints(node: FrameNode, indent: string): string {
  let constraints = '';
  
  // 固定宽高
  if (node.layoutMode !== 'NONE') {
    if (node.primaryAxisSizingMode === 'FIXED') {
      const dimension = node.layoutMode === 'HORIZONTAL' ? 'width' : 'height';
      const size = node.layoutMode === 'HORIZONTAL' ? node.width : node.height;
      constraints += `${indent}.frame(${dimension}: ${size})\n`;
    }
    
    if (node.counterAxisSizingMode === 'FIXED') {
      const dimension = node.layoutMode === 'HORIZONTAL' ? 'height' : 'width';
      const size = node.layoutMode === 'HORIZONTAL' ? node.height : node.width;
      constraints += `${indent}.frame(${dimension}: ${size})\n`;
    }
  }
  
  return constraints;
}

// 应用 Instance 的布局约束覆盖（Fill Container 等）
function applyInstanceLayoutConstraints(instance: InstanceNode, parent: FrameNode, indent: string): string {
  let constraints = '';
  
  if (!parent || !parent.layoutMode || parent.layoutMode === 'NONE') {
    return constraints;
  }
  
  const parentLayoutMode = parent.layoutMode;
  const isHorizontal = parentLayoutMode === 'HORIZONTAL';
  
  // 检查 Instance 的布局约束
  // layoutGrow: 0 = Fixed/Hug, 1 = Fill
  // layoutAlign: 对齐方式
  
  // 主轴方向（水平容器的宽度/垂直容器的高度）
  if (instance.layoutGrow === 1) {
    // Fill Container
    const dimension = isHorizontal ? 'maxWidth' : 'maxHeight';
    constraints += `${indent}.frame(${dimension}: .infinity)\n`;
  } else if (instance.layoutGrow === 0) {
    // Fixed - 使用实际尺寸
    const dimension = isHorizontal ? 'width' : 'height';
    const size = isHorizontal ? instance.width : instance.height;
    constraints += `${indent}.frame(${dimension}: ${size})\n`;
  }
  
  // 交叉轴方向（水平容器的高度/垂直容器的宽度）
  // 检查 layoutAlign 来确定是否 Fill
  if (instance.layoutAlign === 'STRETCH') {
    // Fill Container 在交叉轴
    const dimension = isHorizontal ? 'maxHeight' : 'maxWidth';
    constraints += `${indent}.frame(${dimension}: .infinity)\n`;
  }
  
  return constraints;
}

// ====================

function getAlignment(node: FrameNode): string {
  if (node.layoutMode === 'HORIZONTAL') {
    switch (node.counterAxisAlignItems) {
      case 'MIN': return '.top';
      case 'CENTER': return '.center';
      case 'MAX': return '.bottom';
      default: return '.center';
    }
  } else {
    switch (node.counterAxisAlignItems) {
      case 'MIN': return '.leading';
      case 'CENTER': return '.center';
      case 'MAX': return '.trailing';
      default: return '.center';
    }
  }
}

function getFontWeight(style: string): string {
  const styleLower = style.toLowerCase();
  if (styleLower.includes('thin')) return '.thin';
  if (styleLower.includes('ultralight')) return '.ultraLight';
  if (styleLower.includes('light')) return '.light';
  if (styleLower.includes('medium')) return '.medium';
  if (styleLower.includes('semibold')) return '.semibold';
  if (styleLower.includes('bold')) return '.bold';
  if (styleLower.includes('heavy')) return '.heavy';
  if (styleLower.includes('black')) return '.black';
  return '.regular';
}

function rgbToSwiftUI(rgb: RGB, opacity: number = 1): string {
  const r = rgb.r.toFixed(3);
  const g = rgb.g.toFixed(3);
  const b = rgb.b.toFixed(3);
  
  if (opacity < 1) {
    return `Color(red: ${r}, green: ${g}, blue: ${b}, opacity: ${opacity.toFixed(2)})`;
  }
  return `Color(red: ${r}, green: ${g}, blue: ${b})`;
}

function generateGradient(fill: Paint, indent: string): string {
  if (fill.type === 'GRADIENT_LINEAR') {
    const stops = fill.gradientStops?.map(stop => {
      const color = rgbToSwiftUI(stop.color, stop.color.a || 1);
      return `Gradient.Stop(color: ${color}, location: ${stop.position.toFixed(2)})`;
    }).join(', ') || '';
    
    return `${indent}.fill(LinearGradient(stops: [${stops}], startPoint: .topLeading, endPoint: .bottomTrailing))\n`;
  } else if (fill.type === 'GRADIENT_RADIAL') {
    const stops = fill.gradientStops?.map(stop => {
      const color = rgbToSwiftUI(stop.color, stop.color.a || 1);
      return `Gradient.Stop(color: ${color}, location: ${stop.position.toFixed(2)})`;
    }).join(', ') || '';
    
    return `${indent}.fill(RadialGradient(stops: [${stops}], center: .center, startRadius: 0, endRadius: 100))\n`;
  } else if (fill.type === 'GRADIENT_ANGULAR') {
    const stops = fill.gradientStops?.map(stop => {
      const color = rgbToSwiftUI(stop.color, stop.color.a || 1);
      return `Gradient.Stop(color: ${color}, location: ${stop.position.toFixed(2)})`;
    }).join(', ') || '';
    
    return `${indent}.fill(AngularGradient(stops: [${stops}], center: .center))\n`;
  }
  
  return '';
}

// ==================== Vector Path 转换 ====================

function convertVectorPathToSwiftUI(vectorPath: VectorPath, offsetX: number, offsetY: number, useScale: boolean = false): string {
  const data = vectorPath.data;
  let code = '';
  const commands = parseSVGPath(data);
  
  commands.forEach(cmd => {
    const scaleStr = useScale ? ' * scaleX' : '';
    const scaleStrY = useScale ? ' * scaleY' : '';
    
    switch (cmd.type) {
      case 'M':
        code += `        path.move(to: CGPoint(x: ${cmd.x}${scaleStr} + ${offsetX}, y: ${cmd.y}${scaleStrY} + ${offsetY}))\n`;
        break;
      case 'L':
        code += `        path.addLine(to: CGPoint(x: ${cmd.x}${scaleStr} + ${offsetX}, y: ${cmd.y}${scaleStrY} + ${offsetY}))\n`;
        break;
      case 'C':
        code += `        path.addCurve(to: CGPoint(x: ${cmd.x}${scaleStr} + ${offsetX}, y: ${cmd.y}${scaleStrY} + ${offsetY}), `;
        code += `control1: CGPoint(x: ${cmd.x1}${scaleStr} + ${offsetX}, y: ${cmd.y1}${scaleStrY} + ${offsetY}), `;
        code += `control2: CGPoint(x: ${cmd.x2}${scaleStr} + ${offsetX}, y: ${cmd.y2}${scaleStrY} + ${offsetY}))\n`;
        break;
      case 'Q':
        code += `        path.addQuadCurve(to: CGPoint(x: ${cmd.x}${scaleStr} + ${offsetX}, y: ${cmd.y}${scaleStrY} + ${offsetY}), `;
        code += `control: CGPoint(x: ${cmd.x1}${scaleStr} + ${offsetX}, y: ${cmd.y1}${scaleStrY} + ${offsetY}))\n`;
        break;
      case 'Z':
        code += `        path.closeSubpath()\n`;
        break;
    }
  });
  
  return code;
}

interface PathCommand {
  type: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

function parseSVGPath(data: string): PathCommand[] {
  const commands: PathCommand[] = [];
  const regex = /([MLCQZHV])\s*([-\d.,\s]*)/gi;
  let match;
  let currentX = 0;
  let currentY = 0;
  
  while ((match = regex.exec(data)) !== null) {
    const type = match[1].toUpperCase();
    const coords = match[2].trim().split(/[\s,]+/).map(parseFloat).filter(n => !isNaN(n));
    
    switch (type) {
      case 'M':
        currentX = coords[0];
        currentY = coords[1];
        commands.push({ type: 'M', x: currentX, y: currentY });
        break;
      case 'L':
        currentX = coords[0];
        currentY = coords[1];
        commands.push({ type: 'L', x: currentX, y: currentY });
        break;
      case 'H':
        currentX = coords[0];
        commands.push({ type: 'L', x: currentX, y: currentY });
        break;
      case 'V':
        currentY = coords[0];
        commands.push({ type: 'L', x: currentX, y: currentY });
        break;
      case 'C':
        currentX = coords[4];
        currentY = coords[5];
        commands.push({ 
          type: 'C', 
          x1: coords[0], y1: coords[1],
          x2: coords[2], y2: coords[3],
          x: currentX, y: currentY
        });
        break;
      case 'Q':
        currentX = coords[2];
        currentY = coords[3];
        commands.push({ 
          type: 'Q', 
          x1: coords[0], y1: coords[1],
          x: currentX, y: currentY
        });
        break;
      case 'Z':
        commands.push({ type: 'Z' });
        break;
    }
  }
  
  return commands;
}

function generateChildPath(child: SceneNode, index: number, parent: BooleanOperationNode): string {
  let code = `\n        // Child ${index}: ${child.name}\n`;
  
  if ('vectorPaths' in child && child.vectorPaths && child.vectorPaths.length > 0) {
    const offsetX = child.x - parent.x;
    const offsetY = child.y - parent.y;
    
    child.vectorPaths.forEach((vectorPath, pathIndex) => {
      code += `        // Vector path ${pathIndex}\n`;
      code += convertVectorPathToSwiftUI(vectorPath, offsetX, offsetY);
    });
  } else if (child.type === 'RECTANGLE') {
    const rect = child as RectangleNode;
    const x = rect.x - parent.x;
    const y = rect.y - parent.y;
    code += `        path.addRect(CGRect(x: ${x}, y: ${y}, width: ${rect.width}, height: ${rect.height}))\n`;
  } else if (child.type === 'ELLIPSE') {
    const ellipse = child as EllipseNode;
    const x = ellipse.x - parent.x;
    const y = ellipse.y - parent.y;
    code += `        path.addEllipse(in: CGRect(x: ${x}, y: ${y}, width: ${ellipse.width}, height: ${ellipse.height}))\n`;
  }
  
  return code;
}

function generateStarPath(node: any): string {
  const points = node.pointCount || 5;
  const innerRadius = (node.innerRadius || 0.5) * Math.min(node.width, node.height) / 2;
  const outerRadius = Math.min(node.width, node.height) / 2;
  const centerX = node.width / 2;
  const centerY = node.height / 2;
  
  let code = '';
  for (let i = 0; i < points * 2; i++) {
    const angle = (Math.PI * 2 * i) / (points * 2) - Math.PI / 2;
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const x = centerX + Math.cos(angle) * radius;
    const y = centerY + Math.sin(angle) * radius;
    
    if (i === 0) {
      code += `        path.move(to: CGPoint(x: ${x.toFixed(2)}, y: ${y.toFixed(2)}))\n`;
    } else {
      code += `        path.addLine(to: CGPoint(x: ${x.toFixed(2)}, y: ${y.toFixed(2)}))\n`;
    }
  }
  code += `        path.closeSubpath()\n`;
  
  return code;
}

function generatePolygonPath(node: any): string {
  const points = node.pointCount || 6;
  const radius = Math.min(node.width, node.height) / 2;
  const centerX = node.width / 2;
  const centerY = node.height / 2;
  
  let code = '';
  for (let i = 0; i < points; i++) {
    const angle = (Math.PI * 2 * i) / points - Math.PI / 2;
    const x = centerX + Math.cos(angle) * radius;
    const y = centerY + Math.sin(angle) * radius;
    
    if (i === 0) {
      code += `        path.move(to: CGPoint(x: ${x.toFixed(2)}, y: ${y.toFixed(2)}))\n`;
    } else {
      code += `        path.addLine(to: CGPoint(x: ${x.toFixed(2)}, y: ${y.toFixed(2)}))\n`;
    }
  }
  code += `        path.closeSubpath()\n`;
  
  return code;
}

function generateLinePath(node: any): string {
  return `        path.move(to: CGPoint(x: 0, y: 0))\n` +
         `        path.addLine(to: CGPoint(x: ${node.width}, y: ${node.height}))\n`;
}

// ==================== SwiftUI to Figma 转换 ====================

async function generateFigmaFromSwiftUI(swiftUICode: string) {
  console.log('Parsing SwiftUI code...');
  console.log('Code length:', swiftUICode.length);
  
  // 加载默认字体
  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
  console.log('Font loaded');
  
  // 解析 SwiftUI 代码，构建 AST
  const ast = parseSwiftUIToAST(swiftUICode);
  
  console.log('AST parsed:', ast);
  
  if (!ast || ast.views.length === 0) {
    throw new Error('未能解析 SwiftUI 代码，请检查代码格式');
  }
  
  // 从 AST 生成 Figma 节点树
  const rootNodes: SceneNode[] = [];
  
  console.log('Building Figma nodes from AST...');
  console.log('Total views to process:', ast.views.length);
  ast.views.forEach((view, index) => {
    console.log(`\n=== Processing view ${index + 1}/${ast.views.length}: ${view.name} ===`);
    console.log('View body:', JSON.stringify(view.body, null, 2));
    try {
      const node = buildFigmaNodeTree(view);
      if (node) {
        rootNodes.push(node);
        console.log('✓ Node created:', node.name, 'type:', node.type);
        if ('children' in node) {
          console.log('  Children count:', (node as any).children.length);
        }
      } else {
        console.warn('✗ Failed to create node for view:', view.name);
      }
    } catch (e) {
      console.error('Error building node:', e);
      throw e;
    }
  });
  
  if (rootNodes.length === 0) {
    throw new Error('未能生成任何 Figma 节点');
  }
  
  // 添加到画布并选中
  rootNodes.forEach(node => {
    figma.currentPage.appendChild(node);
  });
  
  figma.currentPage.selection = rootNodes;
  figma.viewport.scrollAndZoomIntoView(rootNodes);
}

// 解析 SwiftUI 代码为 AST
function parseSwiftUIToAST(code: string): any {
  // 提取所有 struct 定义
  const structRegex = /struct\s+(\w+):\s*View\s*\{[\s\S]*?var\s+body:\s*some\s+View\s*\{([\s\S]*?)\}\s*\}/g;
  const structs: any[] = [];
  let match;
  
  while ((match = structRegex.exec(code)) !== null) {
    const structName = match[1];
    const bodyContent = match[2];
    
    structs.push({
      name: structName,
      body: parseViewBody(bodyContent, structName)
    });
  }
  
  return {
    views: structs
  };
}

// 解析视图 body
function parseViewBody(bodyCode: string, structName: string): any {
  bodyCode = bodyCode.trim();
  
  // 移除注释
  bodyCode = removeComments(bodyCode);
  
  // 解析 VStack/HStack/ZStack
  const stackMatch = extractStack(bodyCode);
  if (stackMatch) {
    const stackType = stackMatch.type;
    const params = parseStackParams(stackMatch.params);
    const content = stackMatch.content;
    
    return {
      type: stackType,
      name: structName,
      params: params,
      children: parseStackChildren(content)
    };
  }
  
  // 解析 Text
  const textMatch = bodyCode.match(/^Text\("([^"]+)"\)/);
  if (textMatch) {
    const modifiers = parseModifiers(bodyCode);
    return {
      type: 'Text',
      name: structName,
      content: textMatch[1],
      modifiers: modifiers
    };
  }
  
  // 解析 Rectangle
  if (bodyCode.match(/^Rectangle\(\)/)) {
    const modifiers = parseModifiers(bodyCode);
    return {
      type: 'Rectangle',
      name: structName,
      modifiers: modifiers
    };
  }
  
  // 解析 RoundedRectangle
  const roundedRectMatch = bodyCode.match(/^RoundedRectangle\(cornerRadius:\s*([\d.]+)\)/);
  if (roundedRectMatch) {
    const modifiers = parseModifiers(bodyCode);
    return {
      type: 'RoundedRectangle',
      name: structName,
      cornerRadius: parseFloat(roundedRectMatch[1]),
      modifiers: modifiers
    };
  }
  
  // 解析 Circle/Ellipse
  if (bodyCode.match(/^Circle\(\)/)) {
    const modifiers = parseModifiers(bodyCode);
    return {
      type: 'Circle',
      name: structName,
      modifiers: modifiers
    };
  }
  
  if (bodyCode.match(/^Ellipse\(\)/)) {
    const modifiers = parseModifiers(bodyCode);
    return {
      type: 'Ellipse',
      name: structName,
      modifiers: modifiers
    };
  }
  
  // 解析自定义组件引用（例如：MyButton()）
  const customViewMatch = bodyCode.match(/^(\w+)\(\)/);
  if (customViewMatch) {
    return {
      type: 'CustomView',
      name: customViewMatch[1],
      modifiers: parseModifiers(bodyCode)
    };
  }
  
  return null;
}

// 解析 Stack 参数
function parseStackParams(paramsStr: string): any {
  const params: any = {};
  
  // 解析 alignment
  const alignmentMatch = paramsStr.match(/alignment:\s*\.(\w+)/);
  if (alignmentMatch) {
    params.alignment = alignmentMatch[1];
  }
  
  // 解析 spacing
  const spacingMatch = paramsStr.match(/spacing:\s*([\d.]+)/);
  if (spacingMatch) {
    params.spacing = parseFloat(spacingMatch[1]);
  }
  
  return params;
}

// 移除注释
function removeComments(code: string): string {
  // 移除单行注释
  return code.split('\n').map(line => {
    const commentIndex = line.indexOf('//');
    if (commentIndex !== -1) {
      return line.substring(0, commentIndex);
    }
    return line;
  }).join('\n');
}

// 提取 modifier（支持括号嵌套）
function extractModifier(code: string): { modifier: string; length: number } | null {
  // 跳过开头的空白
  let startWhitespace = 0;
  while (startWhitespace < code.length && /\s/.test(code[startWhitespace])) {
    startWhitespace++;
  }
  
  if (startWhitespace >= code.length || code[startWhitespace] !== '.') {
    return null;
  }
  
  // 匹配 .modifierName(
  const remaining = code.substring(startWhitespace);
  const nameMatch = remaining.match(/^\.([\w]+)\(/);
  if (!nameMatch) return null;
  
  const modifierName = nameMatch[1];
  let i = nameMatch[0].length; // 从开括号后开始
  let parenCount = 1;
  
  // 找到匹配的右括号
  while (i < remaining.length && parenCount > 0) {
    if (remaining[i] === '(') parenCount++;
    if (remaining[i] === ')') parenCount--;
    i++;
  }
  
  if (parenCount !== 0) return null;
  
  const fullModifier = remaining.substring(0, i);
  
  return {
    modifier: fullModifier,
    length: startWhitespace + i
  };
}

// 提取 Stack 结构（支持嵌套）
function extractStack(code: string): { type: string; params: string; content: string } | null {
  const stackRegex = /^(VStack|HStack|ZStack|TabView|NavigationStack)\s*(?:\(([^)]*)\))?\s*\{/;
  const match = code.match(stackRegex);
  
  if (!match) return null;
  
  const type = match[1];
  const params = match[2] || '';
  
  // 找到匹配的右花括号
  const startIndex = code.indexOf('{');
  let braceCount = 1;
  let endIndex = startIndex + 1;
  
  while (endIndex < code.length && braceCount > 0) {
    if (code[endIndex] === '{') braceCount++;
    if (code[endIndex] === '}') braceCount--;
    endIndex++;
  }
  
  const content = code.substring(startIndex + 1, endIndex - 1);
  
  console.log(`extractStack: type=${type}, content length=${content.length}`);
  if (content.length < 200) {
    console.log('Full content:', content);
  } else {
    console.log('Content preview:', content.substring(0, 100), '...');
  }
  
  return { type, params, content };
}

// 解析 Stack 子元素
function parseStackChildren(content: string): any[] {
  console.log('parseStackChildren called, content length:', content.length);
  console.log('First 100 chars:', content.substring(0, 100));
  
  const children: any[] = [];
  content = content.trim();
  
  let i = 0;
  let iterations = 0;
  const maxIterations = 1000; // 防止死循环
  
  while (i < content.length) {
    iterations++;
    if (iterations > maxIterations) {
      console.error('Parsing exceeded max iterations, breaking...');
      console.error('Current index:', i, 'Content length:', content.length);
      console.error('Remaining content:', content.substring(i, Math.min(i + 100, content.length)));
      console.error('Children parsed so far:', children.length);
      break;
    }
    
    const startI = i; // 记录本次循环开始的位置
    
    // 跳过空白
    while (i < content.length && /\s/.test(content[i])) {
      i++;
    }
    
    if (i >= content.length) break;
    
    // 解析嵌套的 Stack
    const nestedStackMatch = extractStack(content.substring(i));
    if (nestedStackMatch) {
      console.log('Found nested stack at index', i, 'type:', nestedStackMatch.type);
      
      const child: any = {
        type: nestedStackMatch.type,
        params: parseStackParams(nestedStackMatch.params),
        children: parseStackChildren(nestedStackMatch.content),
        modifiers: []
      };
      
      // 计算完整的 Stack 长度（包括头部和大括号）
      const stackStart = content.substring(i).indexOf(nestedStackMatch.type);
      const bracketStart = content.substring(i).indexOf('{');
      let braceCount = 1;
      let endPos = bracketStart + 1;
      
      while (endPos < content.substring(i).length && braceCount > 0) {
        if (content[i + endPos] === '{') braceCount++;
        if (content[i + endPos] === '}') braceCount--;
        endPos++;
      }
      
      console.log('Stack length:', endPos, 'moving index from', i, 'to', i + endPos);
      i += endPos;
      
      console.log('After nested stack, index:', i, 'remaining:', content.length - i);
      
      // 收集 modifiers
      while (i < content.length && content.substring(i).trim().startsWith('.')) {
        const prevI = i;
        const result = extractModifier(content.substring(i));
        if (result && result.length > 0) {
          child.modifiers.push(result.modifier);
          i += result.length;
        } else {
          break;
        }
        // 防止死循环
        if (i === prevI) {
          console.warn('Modifier extraction not advancing, breaking');
          break;
        }
      }
      
      children.push(child);
      continue;
    }
    
    // 解析 Text
    const textMatch = content.substring(i).match(/^Text\("([^"]+)"\)/);
    if (textMatch) {
      const child: any = {
        type: 'Text',
        content: textMatch[1],
        modifiers: []
      };
      
      i += textMatch[0].length;
      
      // 收集后续的 modifier
      while (i < content.length && content.substring(i).trim().startsWith('.')) {
        const prevI = i;
        const result = extractModifier(content.substring(i));
        if (result && result.length > 0) {
          child.modifiers.push(result.modifier);
          i += result.length;
        } else {
          break;
        }
        // 防止死循环
        if (i === prevI) {
          console.warn('Modifier extraction not advancing, breaking');
          break;
        }
      }
      
      children.push(child);
      continue;
    }
    
    // 解析 Rectangle
    if (content.substring(i).match(/^Rectangle\(\)/)) {
      const child: any = {
        type: 'Rectangle',
        modifiers: []
      };
      
      i += 'Rectangle()'.length;
      
      while (i < content.length && content.substring(i).trim().startsWith('.')) {
        const result = extractModifier(content.substring(i));
        if (result) {
          child.modifiers.push(result.modifier);
          i += result.length;
        } else {
          break;
        }
      }
      
      children.push(child);
      continue;
    }
    
    // 解析 RoundedRectangle
    const roundedMatch = content.substring(i).match(/^RoundedRectangle\(cornerRadius:\s*([\d.]+)\)/);
    if (roundedMatch) {
      const child: any = {
        type: 'RoundedRectangle',
        cornerRadius: parseFloat(roundedMatch[1]),
        modifiers: []
      };
      
      i += roundedMatch[0].length;
      
      while (i < content.length && content.substring(i).trim().startsWith('.')) {
        const prevI = i;
        const result = extractModifier(content.substring(i));
        if (result && result.length > 0) {
          child.modifiers.push(result.modifier);
          i += result.length;
        } else {
          break;
        }
        if (i === prevI) {
          console.warn('Modifier extraction not advancing, breaking');
          break;
        }
      }
      
      children.push(child);
      continue;
    }
    
    // 解析 Circle
    if (content.substring(i).match(/^Circle\(\)/)) {
      const child: any = {
        type: 'Circle',
        modifiers: []
      };
      
      i += 'Circle()'.length;
      
      while (i < content.length && content.substring(i).trim().startsWith('.')) {
        const prevI = i;
        const result = extractModifier(content.substring(i));
        if (result && result.length > 0) {
          child.modifiers.push(result.modifier);
          i += result.length;
        } else {
          break;
        }
        if (i === prevI) {
          console.warn('Modifier extraction not advancing, breaking');
          break;
        }
      }
      
      children.push(child);
      continue;
    }
    
    // 解析 Image
    const imageMatch = content.substring(i).match(/^Image\(systemName:\s*"([^"]+)"\)/);
    if (imageMatch) {
      const child: any = {
        type: 'Image',
        systemName: imageMatch[1],
        modifiers: []
      };
      
      i += imageMatch[0].length;
      
      while (i < content.length && content.substring(i).trim().startsWith('.')) {
        const prevI = i;
        const result = extractModifier(content.substring(i));
        if (result && result.length > 0) {
          child.modifiers.push(result.modifier);
          i += result.length;
        } else {
          break;
        }
        if (i === prevI) {
          console.warn('Modifier extraction not advancing, breaking');
          break;
        }
      }
      
      children.push(child);
      continue;
    }
    
    // 解析 Spacer
    if (content.substring(i).match(/^Spacer\(\)/)) {
      children.push({ type: 'Spacer' });
      i += 'Spacer()'.length;
      continue;
    }
    
    // 解析自定义组件引用（如 DevicePic(), PhotoCard() 等）
    const customViewMatch = content.substring(i).match(/^([A-Z]\w*)\(\)/);
    if (customViewMatch) {
      const child: any = {
        type: 'CustomView',
        name: customViewMatch[1],
        modifiers: []
      };
      
      i += customViewMatch[0].length;
      
      // 收集 modifiers
      while (i < content.length && content.substring(i).trim().startsWith('.')) {
        const prevI = i;
        const result = extractModifier(content.substring(i));
        if (result && result.length > 0) {
          child.modifiers.push(result.modifier);
          i += result.length;
        } else {
          break;
        }
        if (i === prevI) {
          console.warn('Modifier extraction not advancing, breaking');
          break;
        }
      }
      
      children.push(child);
      continue;
    }
    
    // 跳过不识别的内容（ForEach 等）
    i++;
    
    // 检查本次循环是否推进了索引
    if (i === startI) {
      console.error('Loop iteration did not advance index at position', i);
      console.error('Character:', content[i]);
      i = startI + 1; // 强制推进
    }
  }
  
  return children;
}

// 解析修饰符
function parseModifiers(code: string): any[] {
  const modifiers: any[] = [];
  const modifierRegex = /\.(\w+)\(([^)]*)\)/g;
  let match;
  
  while ((match = modifierRegex.exec(code)) !== null) {
    modifiers.push({
      name: match[1],
      params: match[2]
    });
  }
  
  return modifiers;
}

// 从 AST 构建 Figma 节点树
function buildFigmaNodeTree(view: any): SceneNode | null {
  if (!view || !view.body) {
    return null;
  }
  
  const body = view.body;
  
  // 创建对应的 Figma 节点
  let node: SceneNode | null = null;
  
  switch (body.type) {
    case 'VStack':
    case 'HStack':
    case 'ZStack':
      node = createStackFromAST(body);
      break;
    
    case 'Text':
      node = createTextFromAST(body);
      break;
    
    case 'Rectangle':
      node = createRectangleFromAST(body);
      break;
    
    case 'RoundedRectangle':
      node = createRoundedRectangleFromAST(body);
      break;
    
    case 'Circle':
      node = createCircleFromAST(body);
      break;
    
    case 'Ellipse':
      node = createEllipseFromAST(body);
      break;
    
    case 'Image':
      node = createImageFromAST(body);
      break;
    
    case 'NavigationStack':
    case 'TabView':
      // 特殊容器，当作 Stack 处理
      node = createStackFromAST(body);
      break;
    
    default:
      return null;
  }
  
  // 设置节点名称为 struct 名称
  if (node && body.name) {
    node.name = body.name;
  }
  
  return node;
}

// 从 AST 创建 Stack 节点
function createStackFromAST(ast: any): FrameNode {
  const frame = figma.createFrame();
  frame.name = ast.name || ast.type;
  
  // 设置 Auto Layout
  if (ast.type === 'HStack') {
    frame.layoutMode = 'HORIZONTAL';
  } else if (ast.type === 'VStack') {
    frame.layoutMode = 'VERTICAL';
  } else if (ast.type === 'ZStack') {
    frame.layoutMode = 'NONE';
  }
  
  // 应用参数
  frame.counterAxisSizingMode = 'AUTO';
  frame.primaryAxisSizingMode = 'AUTO';
  frame.itemSpacing = ast.params?.spacing || 8;
  frame.paddingLeft = 16;
  frame.paddingRight = 16;
  frame.paddingTop = 16;
  frame.paddingBottom = 16;
  frame.fills = [];
  
  // 递归创建子节点
  if (ast.children && ast.children.length > 0) {
    ast.children.forEach((child: any, index: number) => {
      const childNode = createChildNodeFromAST(child, index);
      if (childNode) {
        frame.appendChild(childNode);
      }
    });
  }
  
  // 应用修饰符
  if (ast.modifiers) {
    applyModifiersToNode(frame, ast.modifiers);
  }
  
  return frame;
}

// 从 AST 创建子节点
function createChildNodeFromAST(ast: any, index: number): SceneNode | null {
  let node: SceneNode | null = null;
  
  switch (ast.type) {
    case 'Text':
      node = createTextFromAST(ast);
      break;
    
    case 'Rectangle':
      node = createRectangleFromAST(ast);
      break;
    
    case 'RoundedRectangle':
      node = createRoundedRectangleFromAST(ast);
      break;
    
    case 'Circle':
      node = createCircleFromAST(ast);
      break;
    
    case 'Ellipse':
      node = createEllipseFromAST(ast);
      break;
    
    case 'Image':
      node = createImageFromAST(ast);
      break;
    
    case 'Spacer':
      node = createSpacerFromAST(ast);
      break;
    
    case 'VStack':
    case 'HStack':
    case 'ZStack':
    case 'TabView':
    case 'NavigationStack':
      // 嵌套的 Stack
      node = createStackFromAST(ast);
      break;
    
    case 'CustomView':
      // 自定义组件引用，创建一个占位 Frame
      node = figma.createFrame();
      node.name = ast.name;
      (node as FrameNode).resize(100, 100);
      (node as FrameNode).fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 } }];
      break;
  }
  
  // 如果没有指定名称，直接使用类型作为名称
  if (node && !ast.name) {
    node.name = ast.type;
  }
  
  // 应用修饰符
  if (node && ast.modifiers) {
    applyModifiersToNode(node, ast.modifiers);
  }
  
  return node;
}

// 从 AST 创建 Text 节点
function createTextFromAST(ast: any): TextNode {
  const textNode = figma.createText();
  textNode.name = ast.name || 'Text';
  textNode.characters = ast.content || '';
  textNode.fontSize = 16;
  textNode.fills = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }];
  return textNode;
}

// 从 AST 创建 Rectangle 节点
function createRectangleFromAST(ast: any): RectangleNode {
  const rect = figma.createRectangle();
  rect.name = ast.name || 'Rectangle';
  rect.resize(100, 100);
  rect.fills = [{ type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.5 } }];
  return rect;
}

// 从 AST 创建 RoundedRectangle 节点
function createRoundedRectangleFromAST(ast: any): RectangleNode {
  const rect = figma.createRectangle();
  rect.name = ast.name || 'RoundedRectangle';
  rect.resize(100, 100);
  rect.cornerRadius = ast.cornerRadius || 8;
  rect.fills = [{ type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.5 } }];
  return rect;
}

// 从 AST 创建 Circle 节点
function createCircleFromAST(ast: any): EllipseNode {
  const circle = figma.createEllipse();
  circle.name = ast.name || 'Circle';
  circle.resize(100, 100);
  circle.fills = [{ type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.5 } }];
  return circle;
}

// 从 AST 创建 Ellipse 节点
function createEllipseFromAST(ast: any): EllipseNode {
  const ellipse = figma.createEllipse();
  ellipse.name = ast.name || 'Ellipse';
  ellipse.resize(150, 100);
  ellipse.fills = [{ type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.5 } }];
  return ellipse;
}

// 从 AST 创建 Image 节点
function createImageFromAST(ast: any): FrameNode {
  const frame = figma.createFrame();
  frame.name = ast.name || (ast.systemName ? `Image(${ast.systemName})` : 'Image');
  frame.resize(40, 40);
  frame.fills = [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.9 } }];
  
  // 添加一个文本节点显示 SF Symbol 名称
  if (ast.systemName) {
    const text = figma.createText();
    text.name = 'SF Symbol';
    text.characters = ast.systemName;
    text.fontSize = 10;
    text.fills = [{ type: 'SOLID', color: { r: 0.3, g: 0.3, b: 0.4 } }];
    text.textAlignHorizontal = 'CENTER';
    text.textAlignVertical = 'CENTER';
    text.x = 5;
    text.y = 15;
    frame.appendChild(text);
  }
  
  return frame;
}

// 从 AST 创建 Spacer 节点
function createSpacerFromAST(ast: any): RectangleNode {
  const rect = figma.createRectangle();
  rect.name = 'Spacer';
  rect.resize(20, 20);
  rect.fills = [];
  rect.strokes = [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8 } }];
  rect.strokeWeight = 1;
  rect.dashPattern = [4, 4];
  return rect;
}

// 应用修饰符到节点
function applyModifiersToNode(node: SceneNode, modifiers: any[]) {
  modifiers.forEach(mod => {
    if (typeof mod === 'string') {
      // 字符串格式的修饰符
      applyStringModifier(node, mod);
    } else if (mod.name) {
      // 对象格式的修饰符
      applyModifier(node, mod.name, mod.params);
    }
  });
}

// 应用字符串格式的修饰符
function applyStringModifier(node: SceneNode, modifierStr: string) {
  // 解析 .frame(width: 100, height: 50)
  const frameMatch = modifierStr.match(/\.frame\(([^)]*)\)/);
  if (frameMatch) {
    const params = frameMatch[1];
    const widthMatch = params.match(/width:\s*([\d.]+)/);
    const heightMatch = params.match(/height:\s*([\d.]+)/);
    
    if (widthMatch || heightMatch) {
      const width = widthMatch ? parseFloat(widthMatch[1]) : node.width;
      const height = heightMatch ? parseFloat(heightMatch[1]) : node.height;
      if ('resize' in node) {
        node.resize(width, height);
      }
    }
    return;
  }
  
  // 解析 .fill(Color.red)
  const fillMatch = modifierStr.match(/\.fill\(Color\.(\w+)\)/);
  if (fillMatch && 'fills' in node) {
    const color = parseSwiftUIColor(fillMatch[1]);
    if (color) {
      node.fills = [{ type: 'SOLID', color: color }];
    }
    return;
  }
  
  // 解析 .foregroundColor(Color.blue)
  const fgColorMatch = modifierStr.match(/\.foregroundColor\(Color\.(\w+)\)/);
  if (fgColorMatch && 'fills' in node) {
    const color = parseSwiftUIColor(fgColorMatch[1]);
    if (color) {
      node.fills = [{ type: 'SOLID', color: color }];
    }
    return;
  }
  
  // 解析 .font(.system(size: 20))
  const fontMatch = modifierStr.match(/\.font\(\.system\(size:\s*([\d.]+)/);
  if (fontMatch && node.type === 'TEXT') {
    (node as TextNode).fontSize = parseFloat(fontMatch[1]);
    return;
  }
}

// 应用修饰符
function applyModifier(node: SceneNode, modifierName: string, params: string) {
  switch (modifierName) {
    case 'frame':
      applyFrameModifier(node, params);
      break;
    
    case 'fill':
    case 'foregroundColor':
      applyColorModifier(node, params);
      break;
    
    case 'font':
      if (node.type === 'TEXT') {
        applyFontModifier(node as TextNode, params);
      }
      break;
    
    case 'padding':
      if ('paddingLeft' in node) {
        applyPaddingModifier(node as FrameNode, params);
      }
      break;
  }
}

// 应用 frame 修饰符
function applyFrameModifier(node: SceneNode, params: string) {
  const widthMatch = params.match(/width:\s*([\d.]+)/);
  const heightMatch = params.match(/height:\s*([\d.]+)/);
  
  if (widthMatch || heightMatch) {
    const width = widthMatch ? parseFloat(widthMatch[1]) : node.width;
    const height = heightMatch ? parseFloat(heightMatch[1]) : node.height;
    if ('resize' in node) {
      node.resize(width, height);
    }
  }
}

// 应用颜色修饰符
function applyColorModifier(node: SceneNode, params: string) {
  if (!('fills' in node)) return;
  
  // 解析 Color.xxx
  const colorMatch = params.match(/Color\.(\w+)/);
  if (colorMatch) {
    const color = parseSwiftUIColor(colorMatch[1]);
    if (color) {
      node.fills = [{ type: 'SOLID', color: color }];
    }
    return;
  }
  
  // 解析 Color(red: 1, green: 0, blue: 0)
  const rgbMatch = params.match(/red:\s*([\d.]+),\s*green:\s*([\d.]+),\s*blue:\s*([\d.]+)/);
  if (rgbMatch) {
    node.fills = [{
      type: 'SOLID',
      color: {
        r: parseFloat(rgbMatch[1]),
        g: parseFloat(rgbMatch[2]),
        b: parseFloat(rgbMatch[3])
      }
    }];
  }
}

// 应用字体修饰符
function applyFontModifier(node: TextNode, params: string) {
  const sizeMatch = params.match(/size:\s*([\d.]+)/);
  if (sizeMatch) {
    node.fontSize = parseFloat(sizeMatch[1]);
  }
}

// 应用 padding 修饰符
function applyPaddingModifier(node: FrameNode, params: string) {
  const padding = parseFloat(params) || 16;
  node.paddingLeft = padding;
  node.paddingRight = padding;
  node.paddingTop = padding;
  node.paddingBottom = padding;
}

// 解析 SwiftUI 颜色名称
function parseSwiftUIColor(colorName: string): RGB | null {
  const colorMap: { [key: string]: RGB } = {
    'black': { r: 0, g: 0, b: 0 },
    'white': { r: 1, g: 1, b: 1 },
    'red': { r: 1, g: 0, b: 0 },
    'green': { r: 0, g: 1, b: 0 },
    'blue': { r: 0, g: 0, b: 1 },
    'yellow': { r: 1, g: 1, b: 0 },
    'orange': { r: 1, g: 0.5, b: 0 },
    'purple': { r: 0.5, g: 0, b: 0.5 },
    'pink': { r: 1, g: 0.75, b: 0.8 },
    'gray': { r: 0.5, g: 0.5, b: 0.5 },
    'cyan': { r: 0, g: 1, b: 1 },
    'mint': { r: 0, g: 1, b: 0.8 },
    'indigo': { r: 0.29, g: 0, b: 0.51 },
    'teal': { r: 0, g: 0.5, b: 0.5 },
    'brown': { r: 0.6, g: 0.4, b: 0.2 }
  };
  
  return colorMap[colorName.toLowerCase()] || null;
}
