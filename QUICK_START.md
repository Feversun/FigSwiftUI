# 🚀 快速开始

## 完整功能演示

### 📦 准备工作

1. **编译插件**
```bash
cd /Users/howsun/Warp/FigSwiftUI
npm install
npm run build
```

2. **在 Figma Desktop 导入**
- Plugins → Development → Import plugin from manifest
- 选择 `manifest.json`

---

## 🎨 场景 1：基础页面转换

### Figma 设计
```
HomePage (Frame)
├── Header (Frame - Auto Layout Horizontal)
│   ├── Logo (Rectangle)
│   └── Title (Text)
└── Content (Frame - Auto Layout Vertical)
    ├── Description (Text)
    └── Button (Rectangle)
```

### 操作
1. 选择 `HomePage` Frame
2. 运行插件
3. 点击"生成代码"

### 生成结果
```swift
import SwiftUI

// MARK: - Views

struct HomePage: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Header()
            Content()
        }
        .frame(width: 375, height: 812)
    }
}

struct Header: View {
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Logo()
            Title()
        }
        .padding(16)
    }
}

// ...更多代码
```

---

## 🔄 场景 2：Component 复用

### Figma 设计
```
DesignSystem (Frame)
├── PrimaryButton (Component) ✨
│   ├── Background (RoundedRectangle)
│   └── Label (Text "Button")
├── Button1 (Instance) - "登录"
├── Button2 (Instance) - "注册"
└── Button3 (Instance) - "提交"
```

### 操作
1. 创建 `PrimaryButton` Component
2. 在页面中添加多个 Instance
3. 选择整个 `DesignSystem` Frame
4. 运行插件生成代码

### 生成结果
```swift
import SwiftUI

// MARK: - Reusable Components

struct PrimaryButton: View {
    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            Background()
            Label()
        }
        .padding(EdgeInsets(top: 12, leading: 24, bottom: 12, trailing: 24))
        .frame(height: 48)
    }
}

// MARK: - Views

struct Button1: View {
    var body: some View {
        PrimaryButton()  // 复用！
    }
}

struct Button2: View {
    var body: some View {
        PrimaryButton()  // 复用！
    }
}

struct Button3: View {
    var body: some View {
        PrimaryButton()  // 复用！
    }
}
```

**效果：3 个按钮只需定义 1 次！**

---

## 🎯 场景 3：Icon 智能处理

### Icon to PDF 模式

**Figma 设计**
```
IconBar (Frame)
├── home_icon (Vector) 🏠
├── user_icon (Vector) 👤
└── settings_icon (Vector) ⚙️
```

**UI 设置**
- ✅ 选择 "Icon to PDF"

**生成结果**
```swift
struct home_icon: View {
    var body: some View {
        // TODO: 将 "home_icon.pdf" 添加到 Assets.xcassets
        Image("home_icon")
            .resizable()
            .aspectRatio(contentMode: .fit)
            .frame(width: 24, height: 24)
    }
}
```

### Icon to SF Symbol 模式

**Figma 设计**（同上）

**UI 设置**
- ✅ 选择 "Icon to SF Symbol"

**生成结果**
```swift
struct home_icon: View {
    var body: some View {
        Image(systemName: "house")
            .font(.system(size: 16.8))
            .frame(width: 24, height: 24)
    }
}

struct user_icon: View {
    var body: some View {
        Image(systemName: "person")
            .font(.system(size: 16.8))
            .frame(width: 24, height: 24)
    }
}

struct settings_icon: View {
    var body: some View {
        Image(systemName: "gearshape")
            .font(.system(size: 16.8))
            .frame(width: 24, height: 24)
    }
}
```

**智能匹配 SF Symbols！无需手动配置！**

---

## 🎨 场景 4：复杂样式

### Figma 设计
```
Card (Frame)
├── Background (Rectangle)
│   ├── Fill: Linear Gradient (蓝色 → 紫色)
│   ├── Shadow: 0, 4, 12, rgba(0,0,0,0.1)
│   └── Corner Radius: 16
└── Content (Text)
    ├── Font: SF Pro, 18, Semibold
    ├── Line Height: 24
    └── Letter Spacing: 0.5
```

### 生成结果
```swift
struct Card: View {
    var body: some View {
        ZStack(alignment: .topLeading) {
            Background()
            Content()
        }
        .frame(width: 300, height: 200)
    }
}

struct Background: View {
    var body: some View {
        Rectangle()
            .frame(width: 300, height: 200)
            .fill(LinearGradient(
                stops: [
                    Gradient.Stop(color: Color(red: 0.2, green: 0.4, blue: 1.0), location: 0.00),
                    Gradient.Stop(color: Color(red: 0.6, green: 0.2, blue: 1.0), location: 1.00)
                ], 
                startPoint: .topLeading, 
                endPoint: .bottomTrailing
            ))
            .shadow(color: Color(red: 0.0, green: 0.0, blue: 0.0, opacity: 0.10), radius: 12, x: 0, y: 4)
            .cornerRadius(16)
    }
}

struct Content: View {
    var body: some View {
        Text("卡片标题")
            .font(.system(size: 18, weight: .semibold))
            .lineSpacing(6.0)
            .tracking(0.5)
            .foregroundColor(Color(red: 1.0, green: 1.0, blue: 1.0))
    }
}
```

**完整还原所有样式！**

---

## 📊 对比总结

### 传统方式
```
1. 手动测量尺寸 → ⏱️ 10分钟
2. 手动提取颜色 → ⏱️ 5分钟
3. 手动写布局代码 → ⏱️ 30分钟
4. 调试样式 → ⏱️ 20分钟
总计：65分钟 / 页面
```

### 使用插件
```
1. 选择节点 → ⏱️ 10秒
2. 生成代码 → ⏱️ 2秒
3. 复制到 Xcode → ⏱️ 5秒
4. 微调（可选）→ ⏱️ 5分钟
总计：5分钟 / 页面
```

**效率提升：13倍！** 🚀

---

## 💡 最佳实践

### 1. 命名规范
- 使用有意义的节点名称
- Component 用 PascalCase：`PrimaryButton`, `UserCard`
- Frame 用描述性名称：`HomePage`, `ProfileSection`

### 2. 组织结构
```
Page (Frame)
├── Components/     ← 可复用组件
│   ├── Button
│   ├── Card
│   └── Avatar
└── Sections/       ← 页面区块
    ├── Header
    ├── Content
    └── Footer
```

### 3. Icon 处理
- Icon 名称包含关键词：`home_icon`, `user_Icon`, `settingsICON`
- 在插件中选择合适模式：PDF 或 SF Symbol
- 尺寸设计为标准尺寸：16, 20, 24, 32

### 4. 样式管理
- 使用 Figma Styles 管理颜色和文本样式
- 使用 Auto Layout 而不是绝对定位
- 统一圆角、阴影等参数

---

## 🎯 工作流程

```mermaid
Figma 设计
    ↓
使用 Component 模块化
    ↓
运行插件选择模式
    ↓
生成 SwiftUI 代码
    ↓
复制到 Xcode
    ↓
添加交互逻辑
    ↓
完成！✨
```

---

## ❓ 常见问题

### Q: 插件生成的代码需要修改吗？
A: 大部分可以直接使用。可能需要：
- 添加交互逻辑（`@State`, `action`）
- 替换硬编码文本为变量
- 调整动态数据绑定

### Q: Component 复用如何工作？
A: 插件自动识别 Figma Component，生成可复用的 SwiftUI struct，所有 Instance 会引用这个 struct。

### Q: SF Symbol 匹配不准确怎么办？
A: 使用更明确的命名，或选择 "Icon to PDF" 模式导出自定义图标。

### Q: 支持 Dark Mode 吗？
A: 目前生成固定颜色值，需要手动替换为 Color Asset 或使用 `@Environment(\.colorScheme)`。

---

开始使用吧！🚀
