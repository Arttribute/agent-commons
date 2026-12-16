# CommonLab code lab

Open `/labs` and choose **Lessons**. Each public lesson keeps a working copy in this browser. For a shared device, export the project and reset the starter before leaving. Sign in with Commons for the copilot.

## Run a class

1. Open the course in **Teach → Content → Labs**. Choose **New code lab**, a starter, the audience, the pace and the maximum learner assistance.
2. Open the **Class** tab. Edit the steps, adjust the project, then choose **Set as class starter**. Existing learner drafts remain intact. Learners can load the new starter with Reset.
3. Attach the lab to a lesson or live activity. Enrolled learners can also open course labs in Materials. Live labs require attendance in a linked live session.
4. In guided mode, choose the current class step. Pause while discussing a prediction. Open tabs check for changes every six seconds. Individual learners control their own inputs and experiments.
5. Learners use **My work** to save drafts or submit a snapshot and reflection. In **Class**, open a submission and inspect a copy to reproduce it. Feedback goes only to that learner. Reported console output is learner-provided evidence.

The assistance options are off, hints, help building, and help building and running. The learner chooses up to the educator's limit. Live copilot restrictions can lower the limit. A proposed edit is previewed before it can be applied. A run always requires a user's click. Lab submissions and feedback are separate from course grading.

## Runtime notes

- The Uno compiles C++ with AVR GCC and executes the firmware in AVR8js. The first compile fetches the integrity-pinned compiler package from the npm registry. Source stays in the browser during compilation. Declare helper functions before use. The simulator supports signal pins on modules with implicit power, ground, LED resistors and motor drivers. It does not validate physical connections, voltages or current.
- The Pico uses MicroPython with simulated Pin, ADC and PWM interfaces. Use the starter’s asyncio pattern so running loops yield to input changes. General Python and JavaScript programs have a 10 second limit. Board runs stop after three minutes.
- Model notebooks run in a shared MicroPython session with ulab. Try `from ulab import numpy as np` and `plot(values)`. Run all starts fresh. Run a single cell with Shift+Enter. Import accepts small CSV text or Python/Markdown cells from a Jupyter notebook. Imported outputs are ignored. Keep notebooks within 40 cells and 24,000 characters. This environment has no pip, GPU, host files or external network access.
- The copilot receives the current project, notes and recent output on request. Use practice data. Self-guided work stays in browser storage unless shared with the copilot. Class drafts and submissions use the CommonLab database.

## Development

Use the app's pnpm dev and build scripts. Both prepare the browser workers and MicroPython assets under the ignored `public/code-runtime` directory. Run `node scripts/build-code-lab.mjs` after editing a worker in development. Run `pnpm test` for the schema, permission, notebook and model checks.
