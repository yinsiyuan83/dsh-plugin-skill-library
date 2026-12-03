# dsh-plugin-skill-library

A **Skills** panel for DeepSeek Harness: a small `技能库` pill under the composer that opens a classified, Chinese-labelled catalogue of every skill you have installed — with one-click copy of the `/id` you actually type.

The page is not written by hand. It is **generated from your skill directories** on every change, and skills without a Chinese entry get one written by the model automatically.

## What it does

- **Discovers** skills from `~/.dsh/skills`, `<workspace>/.dsh/skills`, and the skills bundled inside the app (`assets/` and `skills/` in `app.asar`)
- **Deletes** a skill from its own row: the directory moves to `~/.dsh/skill-trash/`, never hard-deleted; built-in skills are read-only
- **Multi-select**: a 多选 toggle turns every row into a checkbox-free picker; copy several at once as `/a /b /c`
- **Mirrors** the page into every registered workspace and keeps one global copy at `~/.dsh/skill-library/技能库.html`
- **Regenerates** the page on startup, and 700 ms after any skill directory changes
- **Translates** new skills automatically: name, one-line description, category — written back to `catalog.zh.json`
- **Never overwrites** an entry you wrote by hand; if the model returns something unusable the skill keeps a `待补译` badge and is retried later

## Install

Add the plugin to a DSH profile and enable it in the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: skill-library
      name: 'dsh-plugin-skill-library'
      config:
        workspace: 'D:\\your-workspace'
```

Restart the app once: both halves are loaded at boot.

## Configuration

| Key | Default | Meaning |
|---|---|---|
| `workspace` | `~` | Workspace root; used for the default output directory and for watching `<workspace>/.dsh/skills` |
| `dataDir` | `<workspace>/skill-library` | Where the page, the Chinese catalogue and `skills.json` are written |
| `relativePath` | `skill-library/技能库.html` | Path the pill opens, relative to the session workspace |
| `trashDir` | `~/.dsh/skill-trash` | Where a deleted skill directory is moved; restore by moving it back under `~/.dsh/skills` |
| `absolutePath` | unset | Absolute page path; when set the pill opens this instead of `relativePath` (one file shared by every workspace) |
| `provider` / `model` | `deepseek-official` / `deepseek-flash` | Route used for translation |
| `extraWorkspaces` | `[]` | Additional workspaces whose `.dsh/skills` should be watched |

## Output

Three generated files in `dataDir`, all safe to delete:

- `技能库.html` — single-file page, no external assets
- `catalog.zh.json` — the Chinese name/description/category table; seeded from `lib/catalog.seed.json` on first run
- `skills.json` — structured data for other tools

## Uninstall

Remove the `insert` entry from `cordis.patch.yml`, delete `node_modules/dsh-plugin-skill-library`, restart. Generated files stay in `dataDir` and are harmless.

## Multiple workspaces

The generated page is copied to `<workspace>/skill-library/技能库.html` for every workspace registered in the app, and one copy is kept at `~/.dsh/skill-library/技能库.html`. Set `absolutePath` to that global file if you prefer one copy over per-project ones. Read-only workspaces are skipped with a warning.

## Known limits

- Translation needs the host `llm` service; without it the page still generates, new skills just stay `待补译`
- The open preview does not reload by itself — use the reload control in the sidebar
- `relativePath` is resolved against the session workspace; put `dataDir` outside it and you must override that key

## License

MIT
