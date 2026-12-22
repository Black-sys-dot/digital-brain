# Digital Brain

A desktop app that shows your notes as a galaxy inside a glowing brain, with a floating island and study at its centre.

## Run it

```bash
npm start
```

Or open `release/Digital Brain-0.3.0.AppImage`, which needs nothing installed. Rebuild it with `npm run dist`.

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

The command and the agent tools can add notes and add to them. They have no way to delete or overwrite one. Before changing an agent's JSON settings file, the app keeps a copy ending in `.before-digital-brain`.

## What you see

| In the app | Meaning |
| --- | --- |
| Planet | A note. Bigger means more connections, a ring means four or more |
| Moon | A tag |
| Solid line | A link you wrote with `[[title]]` |
| Dashed line | A link the app found because both notes use the same uncommon words |
| Book in the room | The same note, on its category's shelf (the first 28 of each category) |

## Someone lives there

A person wanders the room and the island: they read, tinker, type and look at the pond. Click them, or press Player (`4`), to see through their eyes.

| Look at this and press `E` | What happens |
| --- | --- |
| Computer | Sit down to browse, search, write and edit your notes |
| A book | Read that note |
| Armchair | Sit and read a random note |
| Robot | It reminds you of a note |
| Workbench | Write down an idea |
| Floor lamp, headphones | Lights and music on or off |
| Pond, big mushrooms | Throw a pebble, bounce |

## Keys

Drag to look, scroll to zoom, `W A S D` to move, `Q E` down and up, `Ctrl K` search, `N` new note, `T` tour, `1 2 3 4` views, `Esc` back, `F11` full screen.

As the person: mouse to look, `W A S D` to walk, `Shift` to run, `Space` to jump, `E` or click to use, `Esc` to free the mouse, and again to leave.

## For developers

- `electron/` window, file storage. `src/graph.js` connections and layout. `src/scene/` the 3D world.
- `electron/brain.js` the `brain` command, `mcp.js` the same as MCP tools, `ops.js` what both share, `agents.js` connecting agents. Built into `dist-cli/brain.mjs`.
- `src/scene/person.js` the figure, `me.js` what they do, `walk.js` where feet can go. `src/player.js` prompts, the computer and the things you can use.
- `npm test` runs the automated tests.
- `tools/bake.sh` redoes the island's lighting in Blender. Run it after changing the fixed shapes in `src/scene/island.js`.
- `tools/check-private.js` keeps notes, keys and personal paths out of the repository. After cloning, turn it on with `git config core.hooksPath .githooks`.
