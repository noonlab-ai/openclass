# @openclass/core

What the local app and the OpenClass website share. Rules: no file system, no network addresses, nothing specific to
either host.

- `format`: labels, limits and checks for a course's files. Plain JavaScript: runs in Node, a Worker and a browser.
- `package`: reads and writes `.oclass` files as bytes. Reading treats the file as made by a stranger: everything is checked.
- `player`: the React lesson player, quiz and Up next. The host says where files are (`LessonFiles`) and provides
  Tailwind with the shadcn color tokens. Add `@source` for this folder to the host's CSS.
