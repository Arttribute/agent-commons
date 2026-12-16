import { gameStarter, webStarter } from "./artifacts.ts";
import { sketchSchema } from "./sketch.ts";
import { template } from "./model.ts";
import { models } from "./models.ts";
import {
  generateSketch,
  type Project,
  type Block,
  type Component,
} from "./project.ts";

const blink: Block[] = [
  { action: "high", pin: 13, value: 1 },
  { action: "print", pin: 13, value: 1 },
  { action: "wait", pin: 13, value: 500 },
  { action: "low", pin: 13, value: 0 },
  { action: "print", pin: 13, value: 0 },
  { action: "wait", pin: 13, value: 500 },
];
const part = (
  kind: Component["kind"],
  pin: number,
  value = 0,
  echo?: number,
): Component => ({
  kind,
  pins: echo === undefined ? [pin] : [pin, echo],
  value,
});
export type Lesson = {
  id: string;
  title: string;
  goal: string;
  steps: string[];
  starter: Project;
};
export const lessons: Lesson[] = [
  {
    id: "blink",
    title: "First light",
    goal: "Make an LED blink, then give it a rhythm of your own.",
    steps: [
      "Follow the yellow wire from D13 through the resistor to the LED. Trace the black wire back to ground. Press Run. Match the light to the ones and zeros in the serial monitor.",
      "Open Blocks. Under Forever, change the first wait from 500 to 100 ms. Predict which part of the blink gets shorter, then run again.",
      "Select the yellow wire from D13 and drag that end to D8. Update both output blocks to pin 8. Run again and explain why changing only the wire left the light dark.",
    ],
    starter: {
      board: "uno",
      components: [part("led", 13)],
      code: generateSketch(blink),
      blocks: blink,
    },
  },
  {
    id: "sketch",
    title: "Blank sketch board",
    goal: "Plan an idea with shapes, handwriting and connected notes.",
    steps: [
      "Choose a rectangle or ellipse. Drag on the canvas, then double-click the shape or use Edit text to name it.",
      "Draw a second shape. Drag an arrow from one shape to the other. Move either shape and see how the arrow follows.",
      "Use the pencil to add a detail. Select multiple objects with Shift or drag around them. Drag the corner of a single shape to resize it.",
      "Open Sketch options to save an editable copy or export an image. You can also sketch alongside a circuit, notebook or 3D project.",
    ],
    starter: { board: "sketch", components: [], code: "", sketch: [] },
  },
  {
    id: "game",
    title: "Make a game",
    goal: "Design a character, test a game and change its rules.",
    steps: [
      "Press Play and drag the character to catch stars. Try the arrow keys too.",
      "Switch to Sketch. Draw your character and return to Game. Press Play to see it move.",
      "In Blocks, find Star falls under Every frame. Change the speed and play again. Select the block and switch to Code to see what changed.",
      "Use Create to add a 3D model, then try the game again. Save your game as HTML or continue in Arcade.",
    ],
    starter: {
      board: "sketch",
      code: "",
      components: [],
      sketch: [],
      studio: {
        open: "game",
        game: { title: "Orbit Run", source: gameStarter },
      },
    },
  },
  {
    id: "video",
    title: "Storyboard a short film",
    goal: "Turn drawings into a timed sequence and experiment with editing.",
    steps: [
      "Open Sketch and draw your opening shot. Return to Video and capture the sketch.",
      "Change the caption and shot length. Add another shot and draw how the scene changes.",
      "Play the sequence and adjust the timing. Reorder the shots to see how the story changes.",
      "Download the storyboard or continue editing a video in your Library.",
    ],
    starter: {
      board: "sketch",
      code: "",
      components: [],
      sketch: [],
      studio: {
        open: "video",
        video: {
          title: "Short film",
          prompt: "Animate the storyboard as one continuous scene.",
          shots: [{ caption: "Once upon a time…", seconds: 3 }],
        },
      },
    },
  },
  {
    id: "website",
    title: "Interactive web page",
    goal: "Code a page around an illustration or a 3D design.",
    steps: [
      "Choose Preview to explore the page. Try the button and drag the artwork.",
      "Open Sketch and draw an illustration. Preview your page again.",
      "Use Blocks to change the paragraph and backdrop colors. Check what happens on a smaller screen.",
    ],
    starter: {
      board: "sketch",
      code: "",
      components: [],
      sketch: [],
      studio: { open: "web", web: { title: "My project", source: webStarter } },
    },
  },
  {
    id: "flow",
    title: "Plan a rover",
    goal: "Turn a sensor reading into a decision and show both possible outcomes.",
    steps: [
      "Follow the arrows. Which part senses the world, and where does the rover decide what to do?",
      "Select the diamond and edit the distance threshold. Connect another rectangle to the decision for the clear path.",
      "Label both arrows. What will happen when a reading is exactly at your threshold?",
      "Add a note explaining how you would test each branch. Export the sketch and open it in the rover lab.",
    ],
    starter: {
      board: "sketch",
      components: [],
      code: "",
      sketch: sketchSchema.parse([
        {
          id: "sensor",
          kind: "box",
          x: 0,
          y: 44,
          w: 164,
          h: 78,
          text: "Read distance",
          fill: "#bdf2e5",
        },
        {
          id: "near",
          kind: "diamond",
          x: 242,
          y: 0,
          w: 202,
          h: 166,
          text: "Closer than 20 cm?",
          fill: "#d8e8ff",
        },
        {
          id: "stop",
          kind: "box",
          x: 526,
          y: 44,
          w: 150,
          h: 78,
          text: "Stop",
          fill: "#ffd8d4",
        },
        {
          id: "read",
          kind: "arrow",
          x: 164,
          y: 83,
          w: 78,
          h: 0,
          from: "sensor",
          to: "near",
        },
        {
          id: "brake",
          kind: "arrow",
          x: 444,
          y: 83,
          w: 82,
          h: 0,
          from: "near",
          to: "stop",
          text: "Yes",
          font: 14,
        },
        {
          id: "question",
          kind: "note",
          x: 22,
          y: 214,
          w: 188,
          h: 136,
          text: "What should happen if the path is clear?",
          fill: "#fff1a8",
          font: 16,
        },
      ]),
    },
  },
  {
    id: "studio",
    title: "3D design studio",
    goal: "Start on a blank workplane or explore a working model. Build with shapes measured in millimeters.",
    steps: [
      "Choose Add shape and pick a box. Drag the colored arrows to move it. Drag empty space to look around and scroll or pinch to zoom.",
      "Select a shape. Try changing its size and color in Properties. Duplicate it and use the round rotation handles to turn the copy.",
      "Try the Humanoid or Rover template. Select an arm or wheel, choose its motion and press Preview. Undo returns to your previous design.",
      "Save an editable model to use in a circuit. Export an STL to inspect in a slicer, or choose GLB to share the color model.",
    ],
    starter: {
      board: "model",
      components: [],
      code: "",
      model: template("blank"),
    },
  },
  {
    id: "tag",
    title: "Design a key tag",
    goal: "Build a small, measured part with a hole for a key ring and a raised detail.",
    steps: [
      "Choose Top view. Select Key tag and find the through-hole. Set the width to 70 mm, keep the thickness at 4 mm and drop it to the bed.",
      "Select Raised dot and duplicate it. Move the copy by 14 mm along X so the dots sit apart and the hole stays clear.",
      "Choose Front view. Check that the dots intersect the top face. A floating detail would print separately.",
      "Export STL, open it in a slicer and inspect the dimensions, hole and first layers. Keep a model file so you can revise the shapes later.",
    ],
    starter: {
      board: "model",
      components: [],
      code: "",
      model: template("tag"),
    },
  },
  {
    id: "assemble",
    title: "Redesign a robot",
    goal: "Take apart a robot, change a detail and fit a new piece that moves with it.",
    steps: [
      "Select Head on the model or in the shape list. Choose Assembly, then Edit 9 individual pieces. Select an eye and change its shape, color or size.",
      "Select Head again. Under Assembly choose Top, pick a cylinder and attach it. Make the cylinder narrow, then fit it to the parent’s top again.",
      "Select Waving arm and open its six pieces. Choose Hand. Under Assembly attach a sphere to the bottom. Press Preview to see the new piece follow the hand.",
      "Select the head and export the selected part. Choose Insert model in another project, then use Attached to and Fit to parent to reuse it.",
    ],
    starter: {
      board: "model",
      components: [],
      code: "",
      model: template("robot"),
    },
  },
  {
    id: "wave",
    title: "Wave with a robot",
    goal: "Use a servo to wave a humanoid robot’s arm and an LED to control its chest light.",
    steps: [
      "Press Run. Watch the arm move and the chest light change. Open Circuit to trace D9 to the servo and D8 to the LED.",
      "Open 3D and select Waving arm. Its pivot follows the servo angle. In Blocks, change the angle limit from 145 to 75 and run again.",
      "Select Resting arm. Under Motion choose Pivot with the same servo. Try reversing the direction. Predict what will change before you run it.",
      "Change the delay to make a slower greeting and give your robot a new color.",
    ],
    starter: {
      board: "uno",
      components: [part("servo", 9), part("led", 8)],
      model: template("robot"),
      code: `#include <Servo.h>
Servo arm;

void setup() {
  Serial.begin(9600);
  arm.attach(9);
  pinMode(8, OUTPUT);
}

void loop() {
  for (int t = 0; t < 300; t += 3) {
    int angle = min(145, 150 - abs(150 - t));
    arm.write(angle);
    digitalWrite(8, angle > 90);
    Serial.println(angle);
    delay(22);
  }
}
`,
    },
  },
  {
    id: "switch",
    title: "A light on demand",
    goal: "Read a pushbutton and use its state to control a light.",
    steps: [
      "Trace the input on D2 and the output on D8. Run and hold the pushbutton. Watch the serial monitor.",
      "Change the condition to pressed == LOW. Predict the light’s resting state before you run.",
      "Add a second LED and resistor between D7 and GND. Set its pin mode in setup and make it light when the first LED is off.",
    ],
    starter: {
      board: "uno",
      components: [part("button", 2), part("led", 8)],
      code: `void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT);
  pinMode(8, OUTPUT);
}

void loop() {
  int pressed = digitalRead(2);
  digitalWrite(8, pressed == HIGH);
  Serial.println(pressed);
  delay(100);
}
`,
    },
  },
  {
    id: "rover",
    title: "Rover parking sensor",
    goal: "Use distance to slow a motor and sound a warning as the rover approaches a wall.",
    steps: [
      "Run the sketch. Slide the distance from 120 cm to 50 cm. Follow the pulse from D4 to TRIG and back to D5 from ECHO.",
      "Open 3D. Move closer than 20 cm. Compare the motor duty cycle and buzzer pitch with the distance in the serial monitor.",
      "Make the rover stop at 35 cm instead. Adjust the speed mapping as well as the warning threshold. Test on both sides of the boundary.",
      "Try a warning pitch that rises as the distance falls. Explain which sensor reading controls each output.",
    ],
    starter: {
      board: "uno",
      components: [
        part("sonar", 4, 120, 5),
        part("motor", 6),
        part("buzzer", 3),
      ],
      code: `void setup() {
  Serial.begin(9600);
  pinMode(4, OUTPUT);
  pinMode(5, INPUT);
  pinMode(6, OUTPUT);
  pinMode(3, OUTPUT);
}

void loop() {
  digitalWrite(4, LOW);
  delayMicroseconds(2);
  digitalWrite(4, HIGH);
  delayMicroseconds(10);
  digitalWrite(4, LOW);
  long cm = pulseIn(5, HIGH, 30000) / 58;
  Serial.print(cm);
  Serial.println(" cm");

  int speed = map(constrain(cm, 20, 100), 20, 100, 0, 255);
  analogWrite(6, speed);
  if (cm <= 20) tone(3, 880);
  else noTone(3);
  delay(150);
}
`,
    },
  },
  {
    id: "arm",
    title: "Steer a robot arm",
    goal: "Map an analog voltage to a servo angle.",
    steps: [
      "Run, then turn the dial connected to A0. Compare the serial readings with the servo angle.",
      "Find the middle of the arm’s travel. Which sensor value puts it there?",
      "Swap the last two arguments to map. Predict the direction of rotation, then limit the motion to 45 through 135 degrees.",
    ],
    starter: {
      board: "uno",
      components: [part("dial", 14, 50), part("servo", 9)],
      code: `#include <Servo.h>
Servo arm;

void setup() {
  Serial.begin(9600);
  arm.attach(9);
}

void loop() {
  int raw = analogRead(A0);
  int angle = map(raw, 0, 1023, 0, 180);
  arm.write(angle);
  Serial.println(raw);
  delay(100);
}
`,
    },
  },
  {
    id: "pico",
    title: "Pico dimmer",
    goal: "Use MicroPython to control LED brightness with a dial.",
    steps: [
      "Run the program and turn the dial. Compare GP26 readings with the brightness on GP15.",
      "Print 65535 - reading instead of reading. Then use that expression for duty_u16 and predict what turning the dial will do.",
      "Change the output to GP16 in the code and move the wire. Can you limit the maximum brightness to half?",
    ],
    starter: {
      board: "pico",
      components: [part("dial", 26, 65), part("led", 15)],
      code: `from machine import Pin, ADC, PWM
import asyncio

dial = ADC(Pin(26))
light = PWM(Pin(15))
light.freq(1000)

async def main():
    while True:
        reading = dial.read_u16()
        light.duty_u16(reading)
        print(reading)
        await asyncio.sleep(0.2)

asyncio.run(main())
`,
    },
  },
  {
    id: "pico-button",
    title: "Pico fan controller",
    goal: "Start a motor with a digital input in MicroPython.",
    steps: [
      "Run the program. Press and release the button on GP2. Watch the motor and the console.",
      "Set the duty to 32768 while the button is down. Compare the reported speed with full duty.",
      "Add an LED and use Pin.OUT and value() to show when the fan is on.",
    ],
    starter: {
      board: "pico",
      components: [part("button", 2), part("motor", 16)],
      code: `from machine import Pin, PWM
import asyncio

switch = Pin(2, Pin.IN, Pin.PULL_DOWN)
fan = PWM(Pin(16))
fan.freq(500)

async def main():
    while True:
        duty = 65535 if switch.value() else 0
        fan.duty_u16(duty)
        print(duty)
        await asyncio.sleep(0.1)

asyncio.run(main())
`,
    },
  },
  ...models,
  {
    id: "python",
    title: "Python playground",
    goal: "Filter noisy sensor data using lists, loops and functions.",
    steps: [
      "Run the code and compare the two outputs. How does a single large reading affect the mean?",
      "Change the threshold so the outlier is excluded. Print the values that remain.",
      "Write a function that accepts a list and returns its filtered average. What should happen for an empty list?",
    ],
    starter: {
      board: "python",
      components: [],
      code: `readings = [18, 21, 20, 98, 23]
limit = 100
valid = [cm for cm in readings if cm < limit]
print(valid)
print(sum(valid) / len(valid))
`,
    },
  },
  {
    id: "javascript",
    title: "JavaScript playground",
    goal: "Write and test a decision rule for a small rover.",
    steps: [
      "Read the function and predict the decision for 20 cm. Run the program to check.",
      "Make the rover slow down between 20 and 50 cm. Add examples at both boundaries.",
      "Handle missing readings and negative distances. Print a message when a reading is invalid.",
    ],
    starter: {
      board: "javascript",
      components: [],
      code: `function decide(cm) {
  return cm <= 20 ? "stop" : "drive";
}

for (const cm of [10, 20, 21, 75]) {
  console.log(cm, decide(cm));
}
`,
    },
  },
];

export function lessonById(id?: string) {
  return lessons.find((lesson) => lesson.id === id);
}
