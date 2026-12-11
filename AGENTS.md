# Vibe 项目规则

- 编辑器业务使用 TypeScript 编写，由外部 Bun 执行构建后的 JavaScript，并通过 Node-API 加载 `engine.node`。SolidJS 负责编辑器界面。
- 项目创建、打开和切换，项目配置，AssetDatabase 索引与查询，`.meta` 和 GUID 分配策略，importer 注册、调度、缓存策略及错误交互均由 TypeScript 管理。新增 importer 时，在 TypeScript 注册文件格式、版本和处理流程。
- C++ 负责底层能力和性能敏感算法，例如文件系统原语、随机字节、流式内容哈希、图像编解码、GPU 上传和渲染。绑定层只暴露通用原语，项目格式、资源目录约定和 `.meta` 规则由脚本层决定。
- 改动跨层时，先补齐最小的通用 C++ 接口，再用 TypeScript 组合完整流程。验证编辑器入口和当前项目格式。
- 项目处于高速开发阶段。以当前设计和格式为准，无需为任何老设计保留兼容逻辑或迁移代码。
- 修改编辑器 TypeScript 后运行 `bun run typecheck`。该命令会根据 C++ 绑定声明生成类型。
- C++ 函数中新建并返回的 `RefCounted` 派生对象必须使用 `SharedPtr<T>` 返回。优先使用 `makeShared<T>()`，裸指针只用于借用已有所有者管理的对象。
