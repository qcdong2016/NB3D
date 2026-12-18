---
name: git-commit
description: Use when GPT or Codex creates or amends Git commits in Vibe. Write commit messages in English and use the historical Codex identity for both author and committer.
---

# Git 提交规范

提交标题和正文均使用英文。标题简要说明本次改动，必要时在正文中补充原因和影响。

GPT 在本仓库中创建的提交，作者（Author）和提交者（Committer）均使用 `Codex <codex@users.noreply.github.com>`。

仅为本次 Git 命令设置身份，保留用户的仓库和全局 Git 配置。确认暂存内容属于本次任务后，按以下方式提交。

```sh
GIT_AUTHOR_NAME=Codex GIT_AUTHOR_EMAIL=codex@users.noreply.github.com \
GIT_COMMITTER_NAME=Codex GIT_COMMITTER_EMAIL=codex@users.noreply.github.com \
git commit -m "Add terrain texture blending"
```

修订 GPT 的提交时，在相同环境下使用 `git commit --amend --reset-author`，避免 Git 沿用旧作者。保留他人已有提交的原始署名。

提交后用 `git log -1 --format='%h %an <%ae> | %cn <%ce>'` 核对两项身份。
