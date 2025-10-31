# Component 复用功能指南

## 🎯 功能概述

插件现在完全支持 Figma 的 Component 系统，能够智能识别和复用 Component，生成模块化的 SwiftUI 代码。

## ✨ 支持的 Figma Component 特性

### 1. Component（组件）
- ✅ 自动识别 Component 定义
- ✅ 生成可复用的 SwiftUI struct
- ✅ 避免重复代码生成

### 2. Instance（实例）
- ✅ 识别 Component 的所有实例
- ✅ 自动引用 Component 定义
- ✅ 保留实例特有的样式覆盖

### 3. Component Set（组件集/变体）
- ✅ 支持 Component variants
- ✅ 自动处理不同状态的组件

## 📝 代码生成示例

### 示例 1：基础 Component 复用

**Figma 结构：**
```
Frame
├── Button (Component)
│   ├── Background (Rectangle)
│   └── Label (Text)
├── Button Instance 1
├── Button Instance 2
└── Button Instance 3
```

**生成的 SwiftUI 代码：**
```swift
import SwiftUI

// MARK: - Reusable Components

struct Button: View {
    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            Background()
            Label()
        }
        .padding(EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16))
        .frame(height: 44)
    }
}

// MARK: - Views

struct Button_Instance_1: View {
    var body: some View {
        Button()
    }
}

struct Button_Instance_2: View {
    var body: some View {
        Button()
    }
}

struct Button_Instance_3: View {
    var body: some View {
        Button()
    }
}

// MARK: - Main View

struct ContentView: View {
    var body: some View {
        VStack(spacing: 0) {
            Button_Instance_1()
            Button_Instance_2()
            Button_Instance_3()
        }
    }
}
```

### 示例 2：带样式覆盖的 Instance

**Figma 结构：**
```
Frame
├── Card (Component)
│   └── Content
├── Card Instance 1 (opacity: 1.0)
└── Card Instance 2 (opacity: 0.5)
```

**生成的 SwiftUI 代码：**
```swift
// MARK: - Reusable Components

struct Card: View {
    var body: some View {
        ZStack(alignment: .topLeading) {
            Content()
        }
        .frame(width: 300, height: 200)
        .fill(Color(red: 1.0, green: 1.0, blue: 1.0))
        .cornerRadius(12)
    }
}

// MARK: - Views

struct Card_Instance_1: View {
    var body: some View {
        Card()
    }
}

struct Card_Instance_2: View {
    var body: some View {
        Card()
            .opacity(0.50)  // Instance 特有样式
    }
}
```

### 示例 3：Component Set（变体）

**Figma 结构：**
```
ButtonSet (Component Set)
├── Primary (Variant)
├── Secondary (Variant)
└── Disabled (Variant)
```

**生成的 SwiftUI 代码：**
```swift
// MARK: - Reusable Components

struct ButtonSet: View {
    var body: some View {
        // 基于第一个 variant 生成
        HStack(alignment: .center, spacing: 8) {
            // ...
        }
    }
}

// TODO: 可以扩展为带参数的 Component
// struct ButtonSet: View {
//     var variant: ButtonVariant = .primary
//     
//     var body: some View {
//         switch variant {
//         case .primary: ...
//         case .secondary: ...
//         case .disabled: ...
//         }
//     }
// }
```

## 🔍 工作原理

### 阶段 1：收集 Component 定义
```typescript
// 遍历整个设计树，找到所有 Component 和 ComponentSet
collectComponents(nodes)
```

### 阶段 2：生成 Component 代码
```typescript
// 为每个 Component 生成 SwiftUI struct
processComponentDefinition(component)
```

### 阶段 3：处理 Instance
```typescript
// Instance 直接引用 Component，不重复生成代码
processInstance(instance) // → 引用 ComponentName()
```

### 阶段 4：组织代码结构
```swift
// 1. Reusable Components（可复用组件）
// 2. Views（视图）
// 3. Main View（主视图）
// 4. Preview
```

## 💡 最佳实践

### 1. 命名规范
- Component 名称使用 PascalCase：`Button`, `Card`, `NavBar`
- Instance 会自动添加后缀或使用自定义名称

### 2. 模块化设计
在 Figma 中：
- 将可复用的 UI 元素创建为 Component
- 使用 Instance 而不是复制粘贴
- 利用 Component Set 管理不同状态

在 SwiftUI 中：
- Component → Reusable SwiftUI View
- Instance → 引用 Component View
- 保持代码 DRY（Don't Repeat Yourself）

### 3. 样式覆盖
- Instance 的独特样式（opacity、transform 等）会自动应用
- Component Properties 会添加 TODO 注释

## 🚀 使用示例

### 设计一个按钮系统

1. **在 Figma 中：**
   - 创建 `PrimaryButton` Component
   - 在多个页面使用 Instance
   - 调整 Instance 的透明度、位置等

2. **生成代码：**
   - 选择包含所有 Instance 的 Frame
   - 运行插件
   - 生成的代码自动模块化

3. **在 SwiftUI 中：**
   ```swift
   // 可以直接使用生成的 Component
   PrimaryButton()
   
   // 或添加自定义参数
   struct PrimaryButton: View {
       var title: String = "Button"
       var action: () -> Void = {}
       
       var body: some View {
           // 生成的代码...
       }
   }
   ```

## 📊 对比：有无 Component 复用

### 不使用 Component（重复代码）
```swift
// 300 行重复代码
struct Button1: View { /* 完整按钮实现 */ }
struct Button2: View { /* 完整按钮实现 */ }
struct Button3: View { /* 完整按钮实现 */ }
// ...10个按钮 = 3000 行代码
```

### 使用 Component（模块化）
```swift
// 30 行 Component 定义
struct PrimaryButton: View { /* 完整按钮实现 */ }

// 10个 Instance = 仅 100 行代码
struct Button1: View { var body: some View { PrimaryButton() } }
struct Button2: View { var body: some View { PrimaryButton() } }
// ...
```

**代码减少：90%** 🎉

## 🔧 技术细节

### Component 缓存机制
```typescript
componentCache: Map<componentId, {
  componentId: string,
  componentName: string,
  structCode: string,
  instances: number  // 记录使用次数
}>
```

### 只生成被使用的 Component
- 如果 Component 没有 Instance，不会包含在输出中
- 自动计算引用次数
- 优化代码体积

## 🎯 总结

通过 Component 复用功能：
- ✅ **代码更简洁**：避免重复代码
- ✅ **维护更容易**：修改 Component 定义即可
- ✅ **结构更清晰**：MARK 注释分区组织
- ✅ **符合 SwiftUI 最佳实践**：模块化设计

这完全对应了 Figma 的 Component 理念！🚀
