# FigSwiftUI - Advanced

一个强大的 Figma 插件，支持将 Figma 设计转换为 SwiftUI 代码，特别增强了对 **Vector 节点** 和 **Boolean Operations** 的支持。

## ✨ 核心功能

### 0. Icon 智能识别（新！）
- ✅ 自动识别包含 "icon"/"Icon"/"ICON" 的节点
- ✅ **Icon to PDF** 模式：生成 PDF 图片占位符
- ✅ **Icon to SF Symbol** 模式：智能匹配 SF Symbols
- ✅ 自动计算合适的尺寸
- ✅ 支持 70+ 常用 Icon 名称映射

### 1. Vector Nodes 支持
- ✅ VECTOR - 自定义矢量路径
- ✅ STAR - 星形
- ✅ POLYGON - 多边形
- ✅ LINE - 线条
- ✅ SVG Path 数据解析（M, L, C, Q, Z 命令）
- ✅ 转换为 SwiftUI `Path` 和 `Shape`

### 2. Boolean Operations 支持
- ✅ UNION - 合并路径
- ✅ SUBTRACT - 路径相减
- ✅ INTERSECT - 路径交集
- ✅ EXCLUDE - 路径异或

### 3. Component 系统（新！）
- ✅ 自动识别 Figma Component
- ✅ 生成可复用的 SwiftUI struct
- ✅ Instance 自动引用 Component 定义
- ✅ 支持 Component Set / Variants
- ✅ 代码自动模块化（MARK 分区）
- ✅ 避免重复代码，减少 90% 代码量

### 4. 基础节点支持
- ✅ Rectangle - 矩形
- ✅ Ellipse - 椭圆
- ✅ Text - 文本
- ✅ Frame/Group - 容器布局

### 5. 样式支持
- ✅ Fill - 填充色
- ✅ Stroke - 描边
- ✅ Opacity - 透明度
- ✅ Corner Radius - 圆角
- ✅ RGB 颜色转换

## 📚 详细文档

- [Component 复用功能指南](./COMPONENT_GUIDE.md) - 如何使用 Component 生成模块化代码

## 🚀 安装和使用

### 1. 安装依赖
```bash
npm install
```

### 2. 编译插件
```bash
npm run build
```

### 3. 在 Figma 中加载插件
1. 打开 Figma Desktop
2. 菜单：Plugins → Development → Import plugin from manifest
3. 选择本项目的 `manifest.json` 文件

### 4. 使用插件
1. 在 Figma 中选择需要转换的节点
2. 运行插件：Plugins → FigSwiftUI - Advanced
3. 点击 "生成代码" 按钮
4. 复制生成的 SwiftUI 代码

## 📝 技术实现

### Vector Nodes 转换
- 解析 Figma 的 `vectorPaths` 属性
- 将 SVG Path 命令转换为 SwiftUI Path API
- 支持 MoveTo, LineTo, CubicBezier, QuadraticBezier, ClosePath

### Boolean Operations 转换
- 识别 UNION, SUBTRACT, INTERSECT, EXCLUDE 四种运算
- 递归处理子节点路径
- 计算相对偏移量
- 生成对应的 SwiftUI Shape 代码

### 样式系统
- 自动提取 Fill、Stroke、Opacity 等属性
- RGB 到 SwiftUI Color 的精确转换
- 支持透明度和多种颜色格式

## 🔧 开发模式
```bash
npm run watch
```

## 📦 项目结构
```
FigSwiftUI/
├── manifest.json      # 插件配置
├── ui.html           # 插件 UI 界面
├── code.ts           # 核心转换逻辑
├── tsconfig.json     # TypeScript 配置
├── package.json      # 项目配置
└── README.md         # 文档
```

## 🎯 示例

### Vector Path 转换示例
```swift
struct MyVectorShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: 10, y: 10))
        path.addLine(to: CGPoint(x: 50, y: 10))
        path.addCurve(to: CGPoint(x: 90, y: 50), 
                      control1: CGPoint(x: 70, y: 10), 
                      control2: CGPoint(x: 90, y: 30))
        path.closeSubpath()
        return path
    }
}
```

### Boolean Operation 转换示例
```swift
struct UnionShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        // Union: 合并所有子路径
        path.addRect(CGRect(x: 0, y: 0, width: 100, height: 100))
        path.addEllipse(in: CGRect(x: 50, y: 50, width: 100, height: 100))
        return path
    }
}
```

## 📄 License
MIT

## 🙏 致谢
感谢 Figma Plugin API 和 SwiftUI 社区的支持。
