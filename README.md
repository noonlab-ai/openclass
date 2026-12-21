<p align="center">
  <img src="brand/final/openclass.svg" alt="OpenClass logo: an open book" width="112">
</p>

<h1 align="center">OpenClass</h1>

Courses with an AI teacher inside, on your own machine.

- **Ask for a course.** Give a title and what you want to learn. Your agent (Claude Code or Codex) plans the lessons,
  you approve, it builds them as animated lessons.
- **Watch and ask.** Pause any lesson and ask "what is this?". Your agent answers in the page.
- **No API keys.** OpenClass never calls a model itself. The agent you already run does the thinking.

## What it makes

![A tour of the example lesson](docs/media/tour.gif)

Five scenes from the example lesson (`examples/lora-math`). Every number and curve is worked out when the lesson is
built, then baked into plain Lottie.

<table>
<tr>
<td width="50%"><img src="docs/media/formula.gif" alt="Formula scene"><br>TeX formulas, drawn symbol by symbol. <i>MathJax</i></td>
<td width="50%"><img src="docs/media/spectrum.gif" alt="Spectrum scene"><br>Singular values of two matrices, bars morph between them. <i>ml-matrix, d3</i></td>
</tr>
<tr>
<td><img src="docs/media/grid.gif" alt="Grid scene"><br>A matrix moves the whole plane; a rank-1 update pushes it along one line. <i>plain JS</i></td>
<td><img src="docs/media/landscape.gif" alt="Landscape scene"><br>A loss landscape with two ways downhill. <i>d3-contour, d3-scale-chromatic</i></td>
</tr>
<tr>
<td><img src="docs/media/outer.gif" alt="Outer product scene"><br>A heatmap filled cell by cell: one column times one row. <i>d3-scale-chromatic</i></td>
<td><img src="docs/media/player.gif" alt="The lesson page"><br>The lesson page: play, pause, jump by chapter, ask about the moment.</td>
</tr>
</table>

## Install

```bash
npx skills add noonlab-ai/openclass        # the skill, for Claude Code or Codex
npm install -g github:noonlab-ai/openclass  # the app and the openclass command
```

Needs Node 22 or newer.

## Use

In Claude Code type `/openclass`; in Codex type `$openclass`:

- `/openclass` — opens the app at http://localhost:3360 and answers your questions while you watch.
- `/openclass new` — makes a new course. You give a title and a description, approve the plan, and it builds.

Your courses are plain folders in `~/OpenClass`.

### Share a course

A `.oclass` file holds a whole course: the animations, the narration, captions, quizzes and pictures. No video.

```bash
openclass export <course>        # writes <course>.oclass (or press Export on the course page)
openclass import <file.oclass>   # adds it to your courses
```

Only finished lessons go in. Scripts and build files stay with you. Import checks the whole file first and never
replaces a course you already have.

## Develop

```bash
git clone https://github.com/noonlab-ai/openclass && cd openclass
npm install && npm link   # also builds the app
npm test                  # unit tests
npm run e2e               # browser tests
npm run dev               # app with hot reload
```

## Credits

- Rendering: [CanvasKit / Skottie](https://skia.org/docs/user/modules/canvaskit/) (BSD-3).
- Math: [MathJax](https://www.mathjax.org/) (Apache-2.0), [d3](https://d3js.org/) (ISC), [ml-matrix](https://github.com/mljs/matrix) (MIT).
- Fonts (SIL OFL 1.1): Geist, DM Serif Display, Caveat, JetBrains Mono NL (licences in `fonts/`).
- UI: [shadcn/ui](https://ui.shadcn.com/) (MIT).

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE): free for any noncommercial use (learning, research, teaching, schools,
charities). For commercial use, ask the author.
