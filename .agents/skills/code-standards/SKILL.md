---
name: code-standards
description: 修改或审查 Vibe 项目代码时遵循架构、TypeScript、C++、资源和验证规范。
---

# Vibe 代码规范

在本仓库实现或审查代码时使用此 Skill。任务指令和用户明确要求优先于本 Skill。

## 开始前

- 遵循任务指令和当前目录层级内其他 `AGENTS.md`；本仓库通用代码规范以本 Skill 为准。
- 检查相邻实现和生成的声明。`build/types/bind.d.ts` 描述 TypeScript 脚本当前可用的原生接口。
- 按当前项目格式实现。项目处于高速开发阶段，以当前设计和格式为准；除非任务明确要求，否则不保留旧设计的兼容逻辑或迁移代码。

## 架构与职责

- 编辑器业务使用 TypeScript 编写，由外部 Bun 执行构建后的 JavaScript，并通过 Node-API 加载 `engine.node`。SolidJS 负责编辑器界面。
- 项目创建、打开和切换，项目配置，AssetDatabase 索引与查询，`.meta` 和 GUID 分配策略，importer 注册、调度、缓存策略及错误交互均由 TypeScript 管理。新增 importer 时，在 TypeScript 中注册其格式、版本和处理流程。
- C++ 负责底层通用能力和性能敏感算法，例如文件系统原语、随机字节、流式内容哈希、图像编解码、GPU 上传和渲染。绑定层只暴露通用原语；项目格式、资源目录约定和 `.meta` 规则由脚本层决定。
- 跨 C++ 与 TypeScript 改动时，先补齐最小的通用 C++ 接口，再用 TypeScript 组合完整流程；同时验证编辑器入口和当前项目格式。
- 编辑器界面使用 SolidJS，并沿用相邻代码中的信号、组件和样式模式。

## TypeScript 与脚本

- 多语言文案集中收录到所属模块独立的 `text.ts` 文件，通用文案复用共享文本。界面通过 `t(text.xxx)` 引用，不在组件、菜单或业务逻辑中内联多语言对象。

- 遵循周边 TypeScript 代码风格：使用 Tab 缩进、双引号、在模块边界声明明确类型，并将辅助函数保持小而专一。
- 只使用生成的绑定声明中存在的引擎 API。不要假设 Vibe 支持 Unity、Cocos 或浏览器的同名接口。
- 脚本装饰器和反射属性应符合 `assets/project-template/vibe-script.d.ts` 与脚本反射实现。
- 项目级约定和资源规则放在 TypeScript 层，不要把它们加入原生绑定。

## C++ 与绑定

- C++ 属性访问函数统一命名为 `getXxx()` 和 `setXxx(...)`，布尔属性也遵循此规则。反射声明的 `Get`、`Set` 对应访问函数名，脚本属性名保持原有语义，例如 `hasPath` 对应 `getHasPath()`。

- C++ 函数中新建并返回 `RefCounted` 派生对象时必须返回 `SharedPtr<T>`，优先使用 `makeShared<T>()`。
- 裸指针只用于借用由其他对象管理生命周期的对象。
- 修改反射原生 API 后，重新生成或检查脚本绑定声明。

## 资源与格式

- 每个已索引资源都应有对应的 `.meta` sidecar，GUID 使用唯一的 32 位小写十六进制字符串。
- importer 的格式、版本、依赖、处理流程和错误交互由 TypeScript 注册与管理。
- 修改序列化项目格式时，同时更新格式版本和所有使用该格式的已提交示例。

## 验证

- 修改编辑器 TypeScript 后运行 `bun run typecheck`。该命令会根据 C++ 绑定声明生成类型。
- 相关的现有构建或验证命令能直接覆盖改动入口或格式时，应运行该命令。
- 用户未要求测试或验证时，不新增测试，也不运行测试套件。
- 完成前检查 `git diff --check` 和最终变更文件列表。
