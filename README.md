# Digital Brain

A desktop app that shows your notes as a galaxy inside a glowing brain, with a floating island and study at its centre.

## Run it

```bash
npm start
```

Or open `release/Digital Brain-0.4.0.AppImage`, which needs nothing installed. Rebuild it with `npm run dist`.

## Your notes

Notes are plain Markdown files in `Documents/Digital Brain`. Any editor or AI tool can read and write them, and new files appear as planets while the app is open.

```markdown
---
title: My note
category: ideas
tags: brain, energy
source: Meeting
link: https://example.com
---

Write anything. Link another note with [[its title]].
```

Categories: `projects`, `research`, `ideas`, `conversations`, `reflections`, `knowledge`.

### Private notes

Press Private on a note to hide it from agents that use the `brain` command or tools. A note that looks like it holds a password, key or card number is hidden until you decide, and Settings lists it. The file itself is not encrypted, so a program that opens the folder directly can still read it. Keep passwords in a password manager.

### Quick note

Turn it on in Settings, then press `Win + Alt + N` anywhere, even with the app closed. Type, press Enter, and it becomes a planet. `Tab` switches to today's page. This needs the KDE desktop.

### Backups

The app copies your notes once a day to `~/.local/share/digital-brain/backups` and keeps the last 14 days plus the first of each month for a year. Settings shows what changed since any day and brings a note back without replacing the one you have.

### Bring in notes

Settings can read a folder of Markdown or text files, or a Notion export. You pick what comes in, and the originals stay as they are.

`brain sync` keeps a copy of notes from your own server, one way, over SSH. It reads an SQLite table called `notes` and never writes to the server:

```bash
brain sync setup my-server /path/to/notes.db
brain sync list
brain sync on "Page title"
brain sync all on      # every page, and new ones later
brain sync auto on     # at login and every 30 minutes
```

### Another folder

To use another folder, start the app with `BRAIN_DIR=/path/to/folder npm start`.

## Let AI agents use it

Open "AI agents" at the bottom of the app. "Connect" sets up Claude Code, Codex, Cursor, Antigravity or OpenCode, and "Disconnect" undoes it. It also installs the `brain` command (needs Node.js), which any other agent can use from a terminal:

```bash
brain search better sleep
brain read "Spaced repetition"
brain add "Try a nap" "20 minutes after lunch" --category ideas --tags sleep
git log -5 | brain add "This week's work"
brain show memory      # lights up matches in the open app
brain help
```

The command and the agent tools can add notes and add to them. They have no way to delete or overwrite one, and they never see private notes. Before changing an agent's JSON settings file, the app keeps a copy ending in `.before-digital-brain`.

## What you see

| In the app | Meaning |
| --- | --- |
| Planet | A note. Bigger means more connections, a ring means four or more |
| Moon | A tag |
| Solid line | A link you wrote with `[[title]]` |
| Dashed line | A link the app found because both notes use the same uncommon words |
| Flower, small tree | A note, and every ten notes. The island grows as you write |
| Book in the room | The same note, on its category's shelf (the first 28 of each category) |

## Day and night

The sky over the island follows your clock, and the lamps come on at dusk. Settings can hold it at day or night. The mind map is always in space.

## Someone lives there

A person wanders the room and the island: they read, tinker, type and look at the pond. Click them, or press Player (`4`), to see through their eyes. Settings changes their hoodie, hair and skin.

| Look at this and press `E` | What happens |
| --- | --- |
| Computer | Opens today's page. Browse, search, write and edit your notes |
| A book | Read that note |
| Armchair | Sit and read a random note |
| Robot | It reminds you of something you wrote a while ago |
| Workbench | Write down an idea |
| Floor lamp, headphones | Lights and music on or off |
| Pond, big mushrooms | Throw a pebble, bounce |

## Keys

Drag to look, scroll to zoom, `W A S D` to move, `Q E` down and up, `Ctrl K` search, `N` new note, `T` tour, `1 2 3 4` views, `Esc` back, `F11` full screen.

As the person: mouse to look, `W A S D` to walk, `Shift` to run, `Space` to jump, `E` or click to use, `Esc` to free the mouse, and again to leave.

## For developers

- `electron/` window, file storage. `src/graph.js` connections and layout. `src/scene/` the 3D world.
- `electron/brain.js` the `brain` command, `mcp.js` the same as MCP tools, `ops.js` what both share, `agents.js` connecting agents. Built into `dist-cli/brain.mjs`.
- `electron/capture.js` quick note and its shortcut, `backup.js`, `import.js`, `sync.js`. `src/private.js` decides what agents may not see.
- `src/scene/day.js` the sky by the clock, `garden.js` the plants that grow.
- `src/scene/person.js` the figure, `me.js` what they do, `walk.js` where feet can go. `src/player.js` prompts, the computer and the things you can use.
- `npm test` runs the automated tests.
- `tools/bake.sh` redoes the island's lighting in Blender. Run it after changing the fixed shapes in `src/scene/island.js`.
- `tools/check-private.js` keeps notes, keys and personal paths out of the repository. After cloning, turn it on with `git config core.hooksPath .githooks`.
