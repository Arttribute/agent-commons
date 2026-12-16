# CommonLab code lab

## Blocks and Code

Choose **Blocks** or **Code** to see one view at a time. Both edit the same program. Select a block and switch to Code to find its lines. Place the cursor on a line and switch back to find the block. **Custom code** opens the corresponding source. It stays in the program when you switch views.

- **On start** runs once. **Forever** repeats. **Every frame** updates a game or canvas. The colored bracket shows which actions belong together. Use the **+** at the bottom to add inside that group.
- Drag the dotted handle to a highlighted connection, or tap the handle and choose **Connect here**. You can also use Tab and Enter. Press Escape to cancel. Moving a complete repeat moves its contents. Keep both sides of an if / else together by moving the actions inside them.
- Try **Wave with a robot**. Change the arm limit from 145 to 75, then run it. Use **Restore starter code** next to the language selector to recover the original program without changing the robot, circuit or other language drafts. You can undo the restore.
- A course manager can set **Default code view** when creating a lesson or later in **Class**. The setting applies when someone opens the lesson. Learners can switch independently. A notebook uses one view across its code cells.
- For source that maps well to blocks, write one statement per line. Indent function, decision and loop bodies. Place closing braces on separate lines. Test changes with Run or Play. Moving instructions can change when a variable is available.

## Reconnecting to Commons

Use the same Commons account for Copilot, Library and Arcade. If access expires, use **Reconnect Commons**, finish signing in in the new tab, then return to the open project. Retry the action once. CommonLab does not automatically repeat uploads, draft creation or paid requests. A temporary provider outage or rate limit may require waiting before trying again.

Open [the studio](https://commonlab.agentcommons.io/labs) and choose **Templates** or **Lessons** in the toolbar. CommonLab provides the practice templates. Each keeps a separate working copy in this browser. On a shared device, export your work and reset the starter before leaving. Sign in with Commons to see course lessons and use the copilot.

## Turn a practice project into a course lesson

1. Open a template, then edit the circuit, model, drawing, notebook or code. In **Guide**, choose **Create lesson**. This action is available to managers of a course with an assigned educator.
2. Pick a course and check the owner. The course educator owns the new lesson. CommonLab records who created it separately, including when a collaborator approves a copilot action. The original practice template stays available to everyone.
3. Set the title, instructions, pace and maximum copilot assistance. Choose **Limit to live session participants** for a lab that should only open through a linked session.
4. Choose **Create and open**. This copies the project, custom parts and language drafts. Personal notes and progress stay in the browser. Enrolled learners can open course labs once the course is published.
5. In **Class**, edit the steps or set the lesson feed. To include the lab in the course outline, attach it to the relevant lesson in the course editor. Creating a studio lab on its own leaves the outline unchanged.

## Move between views

Try the [sketch board](https://commonlab.agentcommons.io/labs?lesson=sketch), [game](https://commonlab.agentcommons.io/labs?lesson=game), [video storyboard](https://commonlab.agentcommons.io/labs?lesson=video) or [web page](https://commonlab.agentcommons.io/labs?lesson=website).

1. Sketch a character or machine. Shift-select multiple objects. Hold Space and drag to pan, or move two fingers on the canvas. Use the toolbar or Cmd/Ctrl+Z to undo. Cmd/Ctrl+Shift+Z and Ctrl+Y redo. Text fields keep native undo.
2. Choose **Create**. A 3D model made from strokes is an editable relief. The front view command can replace the sketch with a projection of those parts. Use the project tabs to switch without rebuilding. A derived model keeps its own edits until you explicitly regenerate it.
3. Choose **Circuit** in Create and pick a starter. Inspect the connections in Schematic, try the code, and map moving parts to signals in 3D. A drawing alone cannot specify a safe electrical design. Inspect the proposed wiring, parts and behavior before use.
4. Choose **Game** or **Web page**. In Source, use `lab.draw(ctx, x, y, size, angle)` for the current artwork. It draws a simplified projection when using the 3D model. Play and Preview run the HTML in a sandbox after approval. Use **Copy to Arcade** for a new private game draft.
5. Use **Video** to capture individual drawings, change shot order or timing, and attach local clips. Uncaptured shots follow the current artwork. Local clips must be reconnected after leaving. Export records the sequence in real time without sound. Use Library for further media editing. **Speech** can use the captions as a script. **Music** can use the artwork and the story.
6. For generated media, choose the model, supported references and settings. Getting an estimate with artwork saves the reference in your Library. Confirm the displayed credits separately to start generation. Availability and billing depend on your account. You can attach media to the export without putting it in a shared board.

Use **Annotate workspace** to pin a point or highlight a region. Select source text before opening notes to quote it. Open a note to focus Copilot, mark it resolved or delete it. Sketch and circuit pins track pan and zoom. Preview pins are relative to the viewport.

## Work together

- Sign in and choose **Work together**. In a practice template share a new copy, then copy the invitation link. Signed-in people who have that link can join. In a course, an educator starts or resumes the class board and participants choose **Join class board**. Enrollment and live-session checks still apply.
- The host can select editing, viewing or closed access. Each participant has an independent view. Display names, pointers, project edits and annotations are shared. Chat, screen attachments and private reflections are separate. Small groups can use direct WebRTC data channels for cursor positions and change notifications. Project changes pass through the server with version checks.
- Independent edits can merge. If both people change the same part, download a copy before loading the shared version. Wait for **In sync** before leaving. Leave to resume your personal draft, or explicitly keep a copy and leave. Submit from your personal workspace.

## Export a demo and build files

Open **Export kit**, check annotations, add any media and download the ZIP. Extract it and open `index.html` to present. Inspect code before running it. Import `commonlab-project.json` into the original template to resume editing.

The kit includes the relevant SVG, PNG, HTML, firmware or other source, notebook, captions, parts and connection tables. The JSON netlist is specific to CommonLab. 3D projects include GLB in meters and binary STL in millimeters for the assembly and its parts. Check dimensions, separate shells, clearances and supports in a slicer. Simulation and mesh export cannot verify printability or physical circuit safety.

## Wire a circuit

- Click or drag a component from the palette. Drag the part itself to reposition it. Select it to rotate or remove it. Its wires follow its terminals.
- Drag from one terminal to another, or click the first terminal, click any bends, then click the other terminal. Press Escape to cancel. Wires can share a terminal. Crossing wires stay independent.
- Select a wire to change its color, move a segment or drag either end to a different terminal. Double-click a wire to add a bend and double-click a bend to remove it. Use Undo or Redo to revisit edits.
- Try a mini breadboard. The five holes A–E in each numbered column are connected. F–J form a separate group. Hover to highlight a group.
- Use the sidebar and Code toggles to make space. Expand the canvas to hide both panels, then restore them. The lesson, components and serial monitor also fold individually. Use the wheel or zoom controls for fine work. Drag empty space to pan.
- The simulator follows terminal connections through resistors and breadboard strips. Check the console for open connections or conflicting signals. The model covers basic logic, sensor inputs and PWM. It does not calculate resistance, current or component damage. Motor control is virtual. Physical motors require a driver.

## Bring a part to class

In an Uno or Pico project, open **Guide → Components → Design part**. Choose a behavior, shape and color. Drag each terminal in the preview, or set its edge and slot in the table. Give the pins names learners will see on the canvas. Use the notes to explain how this part works. Choose **Save part** and drag the new item from the palette. Rotate, wire and test it like any other component.

To share the palette, use **Class → Set as class starter**. New learners receive the project and existing learners can use the new parts without replacing their drafts. Each placed copy carries its own definition. Updating a design in your project updates its matching copies. Disconnect a wired terminal before changing its name or role, or give the design a new name and save a copy. Removing a palette entry leaves placed copies intact.

For file exchange, use [the example part](../public/signal-light.part.json) and [the JSON Schema](../public/commonlab-part-v1.schema.json). Choose **Import** in Components to inspect a file before saving it. The designer applies the following rules in addition to checking the schema.

- A version 1 file contains JSON data only, up to 16 KiB. A palette holds up to 24 designs and a circuit holds up to 16 placed components.
- Each part has 2–16 terminals. Each terminal ID uses up to ten letters, digits, underscores, plus or minus signs. IDs must be unique ignoring case. Each edge has five slots, counted left to right or top to bottom. Two pins cannot occupy one slot.
- The wire endpoint uses the zero-based component index and the pin ID, such as `2.IN`. The role tells the simulator how the pin behaves. Pins with the same role are linked inside the part. The designer checks required roles and detects incomplete circuits when you run.
- Behaviors reuse the simulated LED, resistor, pushbutton, potentiometer, motor, buzzer, servo and Uno ultrasonic sensor. **Connector** allows up to eight independent groups. Each used group must contain at least two terminals. These models cover logic, basic PWM and supported sensor readings. A file cannot load code or add a new physical solver.

## Choose a language

Open **Code → Programming language**. Each language keeps an independent program in the project, including the Uno blocks when you leave C++. Switching retains wiring and restores the previous program for the selected language. The source download exports only the current language. Export the project for all drafts.

| Workspace | Languages |
| --- | --- |
| Uno | Arduino C++ with blocks or text, MicroPython, JavaScript and TypeScript |
| Pico | MicroPython, JavaScript and TypeScript |
| Code playground | MicroPython, JavaScript and TypeScript |
| Model notebooks | MicroPython with ulab |

Only Uno C++ produces AVR firmware for the emulator. MicroPython uses simulated machine.Pin, ADC and PWM. JavaScript and TypeScript use virtual pins. Use digitalRead, digitalWrite, analogRead (0–1023), analogWrite (0–255), pwm(pin, duty, Hz) and await delay(ms). For example, `digitalWrite(13, HIGH)` powers a simulated D13 output. TypeScript loads its transpiler on demand and reports syntax errors. There is no full type checker. All three scripting languages run in isolated browser workers.

See [Lesson feeds](live-guidance.md) for educator video and tutor controls.

## Run a class

1. Open the course in **Teach → Content → Labs**. Choose **New code lab**, a starter, the audience, the pace and the maximum learner assistance.
2. Open the **Class** tab. Edit the steps, adjust the project, then choose **Set as class starter**. Existing learner drafts remain intact. Learners can load the new starter with Reset.
3. Attach the lab to a lesson or live activity. Enrolled learners can also open course labs in Materials. Live labs require attendance in a linked live session.
4. In guided mode, choose the current class step. Pause while discussing a prediction. Open tabs check for changes every six seconds. Individual learners control their own inputs and experiments.
5. Learners use **My work** to save drafts or submit a snapshot and reflection. In **Class**, open a submission and inspect a copy to reproduce it. Feedback goes only to that learner. Reported console output is learner-provided evidence.

The assistance options are off, hints, help building, and help building and running. The learner chooses up to the educator's limit. Live copilot restrictions can lower the limit. Choose a **Model** in Copilot for chat and live hints. Educators can restrict the list in **Class**. In Build and run, learners may opt into automatically applying reversible edits if the educator enables that tool. Other proposals wait for review. Classroom screen attachments, automatic edits and transfers to Library or Arcade start disabled. **Workspace view** sends available canvas stills with a request. Turning it off keeps structured project context. **Attach screen** captures a single user-selected still for review, ends capture and sends it only with the next message. A run always requires a user's click. Lab submissions and feedback are separate from course grading.

## Runtime notes

- The Uno compiles C++ with AVR GCC and executes the firmware in AVR8js. The first compile fetches the integrity-pinned compiler package from the npm registry. Source stays in the browser during compilation. Declare helper functions before use. Older projects open with their signal pins converted to editable leads, including ground and power where needed.
- The Pico uses MicroPython with simulated Pin, ADC and PWM interfaces. Use the starter’s asyncio pattern so running loops yield to input changes. General Python and JavaScript programs have a 10 second limit. Board runs stop after three minutes.
- Model notebooks run in a shared MicroPython session with ulab. Try `from ulab import numpy as np` and `plot(values)`. Run all starts fresh. Run a single cell with Shift+Enter. Import accepts small CSV text or Python/Markdown cells from a Jupyter notebook. Imported outputs are ignored. Keep notebooks within 40 cells and 24,000 characters. This environment has no pip, GPU, host files or external network access.
- The copilot receives the current project, notes and recent output on request. Use practice data. Self-guided work stays in browser storage unless shared with the copilot. Class drafts and submissions use the CommonLab database.

## Development

Use the app's pnpm dev and build scripts. Both prepare the browser workers and MicroPython assets under the ignored `public/code-runtime` directory. Run `node scripts/build-code-lab.mjs` after editing a worker in development. Run `pnpm test` for the schema, permission, notebook and model checks.
