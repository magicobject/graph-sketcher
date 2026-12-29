# Graph sketcher

A free graph sketching app for GCSE, A-level and Further Maths. It runs in a web browser, on a computer or a phone, with nothing to install and no account.

Type `y = x^2 - 4` and the graph appears, with its roots, turning points and asymptotes labelled exactly. Then drag it to see a transformation, slide along it to see its gradient, shade the area under it, or reflect it to see its inverse.

**Status: being built.** `delivered/` lists the finished parts.

| Read this | To find out |
|---|---|
| [docs/plan.md](docs/plan.md) | What it is, who it is for, what makes it worth building, and the order of work |
| [docs/spec/1-input-language.md](docs/spec/1-input-language.md) | What a student can type and exactly what it means |
| [docs/spec/2-maths-engine.md](docs/spec/2-maths-engine.md) | How the maths is worked out |
| [docs/spec/3-tools.md](docs/spec/3-tools.md) | What each tool does, with numbered acceptance criteria |
| [docs/spec/4-interface.md](docs/spec/4-interface.md) | Screens, phone layout, accessibility |
| [docs/spec/5-architecture.md](docs/spec/5-architecture.md) | How the code is arranged, links, security, how it joins the course site |
| [docs/test-plan.md](docs/test-plan.md) | How we will know it works |
| [docs/work-packages.md](docs/work-packages.md) | The build, cut into pieces that can be handed out |

## From a terminal

You can open the app with curves already drawn, straight from a terminal. It works on Windows, a Mac and Linux. Node 24 or later is needed, as for the rest of the project.

In the project folder, run these three commands once, in order:

```
npm ci                # installs the project's build tools
npm run build         # makes dist/, the app, and dist-cli/sketch.js, the command
npm link              # makes "sketch" available in any folder on this computer
```

Until the live site is working, `sketch` opens the copy you built. Here are three examples:

```
sketch "y = x^2 - 4" "y = x" "area 0 to 3" --level a-level
sketch "sin x" --degrees
sketch "x^2" "window -5 to 5" --print
```

The first draws two curves and shades the area between 0 and 3. The second draws a sine curve in degrees. The third prints the address and opens nothing. Add `--help` to see every option.

Always put each curve in double quotes, because some characters mean something else to the terminal. Two cases need more care:

- **PowerShell (Windows):** inside double quotes a `$` starts a variable and a backtick is an escape character. For a curve with either of them, use single quotes instead, where both are plain text.
- **bash or zsh (Mac and Linux):** inside double quotes a `$` starts a variable and a backtick runs a command. For a curve with either of them, use single quotes instead, where both are plain text.

If a curve cannot be read, the command explains why in the terminal and opens nothing.

## Working on it

Node 24 or later.

```
npm ci
npm test              # types, unit tests and repo rules, a few seconds
npm run build         # makes dist/, the app
npm run test:browser  # builds, then tests it in a browser
```

Tests for parts that are not built yet are shown as skipped. The `delivered/` folder says which parts are finished. `npm run fixtures` remakes the answers the tests check against (needs Python with SymPy and mpmath); only the lead does that.
