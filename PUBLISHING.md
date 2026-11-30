# 发布清单

包已经可发布。这台机器上 **没有 git、没有 node/npm**，所以下面分成「装工具」和「发布」两段。

GitHub 账号：`yinsiyuan83`（已填进 package.json 与 catalog-entry.json）。

---

## 一、先装两样东西

在 PowerShell 里：

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

装完**关掉再开一个终端**（PATH 才会更新），然后确认：

```powershell
node -v
npm -v
git --version
```

## 二、代码上 GitHub

仓库现在是空的（你账号下还没有仓库）。两步：

**1. 建仓**：GitHub 右上角 ➕ → New repository → 名字填 `dsh-plugin-skill-library` → **不要**勾 README/.gitignore/LICENSE → Create。

**2. 推代码**：

```powershell
cd D:\skill\plugin-repo
git init -b main
git config user.name "yinsiyuan83"
git config user.email "yinsiyuan83@users.noreply.github.com"
git add .
git commit -m "feat: skill library plugin 0.2.1"
git remote add origin https://github.com/yinsiyuan83/dsh-plugin-skill-library.git
git push -u origin main
```

不想装 git 也行：建好仓后点 **Add file → Upload files**，把 `D:\skill\plugin-repo` 整个文件夹拖进去，commit。

## 三、发到 npm

```powershell
cd D:\skill\plugin-repo
npm login
npm publish
```

验证：

```powershell
npm view dsh-plugin-skill-library version    # 应输出 0.2.1
```

之后再发新版：改 `package.json` 的 `version` → `npm publish`。

## 四、进市场

仓库页右侧 About 旁的齿轮 → Topics 加一个 **`dsh-plugin`**。

带这个 topic 的公开仓库会被市场静态校验（只读文件树：`package.json` 有没有 `dsh.bundle.patch`、patch 文件在不在），通过后自动收录。npm 上架之后，市场才会显示一键安装命令。

## 五、想进精选目录（可选）

Fork `imsai-sh/awesome-deepseek-harness-plugins`，只新增一个文件：

`catalog/plugins/yinsiyuan83--dsh-plugin-skill-library.json`

内容用 `catalog-entry.json`。PR 标题 `catalog: add yinsiyuan83/dsh-plugin-skill-library`。别动 README 和工作流。

## 已知的坑

- `dataDir` 默认 `<workspace>/skill-library`；换 workspace 时客户端的 `relativePath` 要跟着改，否则胶囊点开是空白
- 补译依赖宿主 `llm` 服务；别人的机器上没配模型时，只生成页面、不补中文
- 页面打开后不会自动重载
