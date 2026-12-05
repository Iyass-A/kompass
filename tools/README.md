# Kompass tools

All data lives encrypted in `data/log.jsonl`, one encrypted batch per line.
Adding data needs only the public key in `data/keys.json`. Reading needs the password.

```
node tools/add.mjs batch.json                                     # append records
KOMPASS_PASSWORD=… node tools/read.mjs                             # decrypt and print
KOMPASS_PASSWORD=old KOMPASS_NEW_PASSWORD=new node tools/passwd.mjs   # change the password
```

Never commit a plaintext batch file.

## Record types

Later records win (ordered by `ts`). Records with an `id` replace earlier records with the same `id`.

| type | fields |
|---|---|
| `config` | `data`: targets and rules (start/goal weight and dates, height, birth date, activity, deficit, protein/fat per kg, fiber, sleep targets, fixed wake days) |
| `day` | `date`, `data`: `weight`, `bed` (night before, "HH:MM"), `wake`, `meds` (true/false), `medsTime`, `water` (L), `creatine` (g), `bp` `{am:[sys,dia], pm:[sys,dia]}`, `jaw` (0–10), `partial`, `notes` `{ar,de,en}`. `null` removes a field. |
| `meal` | `id`, `date`, `time`, `name` `{ar,de,en}`, `kcal`, `p`, `c`, `f`, `fib`, `salt`, `src` (`label`/`estimate`/`mixed`), `caffeine`, `note` |
| `block` | `id`, `date`, `start`, `end`, `cat`, `label` `{ar,de,en}`, `approx` |
| `workout` | `id`, `date`, `start`, `minutes`, `title`, `items`: `[{ex, kg, reps, sets, sec, min, km, perArm, note}]` |
| `plan` | `date`, `data`: `blocks` `[{start, end, cat, label, approx}]`, `budgets` `{cat: hours}`, `bed`, `wake`, `meals` `["12:00","18:00"]`. A later plan for the same date replaces the earlier one. |
| `event` | `id`, `kind` (`exam`/`appointment`/`deadline`/`trip`/`holiday`), `date`, `end`, `time`, `until`, `title` `{ar,de,en}`, `place`, `note`, `area`, `project` |
| `progress` | `id`, `project`, `item`, `status` (`done`/`almost`), `date` |
| `delete` | `id` of the record to remove |

`config.data` also holds `projects` `[{id, cat, area, mode, deadline, name, goal, weekly, next, milestones, chapters}]`,
`cats` (personal time categories with `color`, `area` and names) and `name`.
Areas: `body`, `mind`, `learning`, `work`, `people`, `basics`. Project modes: `focus`, `maintain`, `paused`, `planned`, `done`.
