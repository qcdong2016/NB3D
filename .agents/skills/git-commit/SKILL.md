---
name: git-commit
description: Use when GPT or Codex creates or amends Git commits in Vibe. Write commit messages in English and use the configured Git identity.
---

# Git 提交规范

提交标题和正文均使用英文。标题简要说明本次改动，必要时在正文中补充原因和影响。

提交前确认暂存内容属于本次任务。使用 Git 当前配置的身份，保留他人已有提交的原始署名。

提交后用 `git log -1 --format='%h %an <%ae> | %cn <%ce>'` 核对两项身份。
