export const steps = [
  [
    "1. Set up the bench",
    "Clamp the base. Fit the fixed spine, actuator shelves and foam targets. Keep the covers off for the first test.",
  ],
  [
    "2. Inspect the connections",
    "In 3D, choose Inside. Select any servo to trace its signal, 5 V supply and return. Use Section to cut through the assembly.",
  ],
  [
    "3. Try a pickup",
    "Select Simulate, Arm and Target. Grip the ball, then Lift. Wait for each move to finish. Lower before Release.",
  ],
  [
    "4. Test the other joints",
    "Try Kick and Wave one at a time. Move Range to simulate an object passing the head. Disarm when done.",
  ],
  [
    "5. Prepare a build",
    "Export the robot build pack. Check the drawings, measured hardware and power isolation before fitting the horns. The simulated ball path assumes contact. There is no force or balance test.",
  ],
] as const;

export const guide = `# Striker 1 • supported tabletop humanoid

Design review prototype. Units are millimetres. This kit demonstrates a slow two-finger pickup and a separate foam-ball tap. A rigid spine and clamped base carry its weight. It has no walking gait. The two ball locations are independent. Move the foam ball by hand with the power off, or use two balls.

## Start here

- Open model/assembly.glb in a glTF viewer, or the editable circuit in Agent Commons. Inside reveals the electronics and their signal paths. Section clips the model. Each mechanical item in placement.csv is keyed to a numbered mesh and a parent. Select a motor and follow its three leads in connections.csv.
- The assembly STL is a fit reference. Never print the whole scene as one solid. Electronics, horns, leads, camera, foam and target volumes are envelopes. Print or fabricate selected rigid parts only. Internal features of purchased hardware and fasteners are omitted. Leads show connectivity. Measure slack with a cord on the real rig before cutting wires.
- Use reference/stock.csv and the numbered 1:1 SVG or DXF sheets. U goes right and V goes up. The CSV names the two world axes for each piece. Cut is the outer profile, Drill is a through hole, Locate is a centre mark and Labels is text. Hide Locate and Labels during cutting. Set tool compensation in CAM after a test coupon. Some labels sit outside the stock. Round only the edges clear of glue joints.
- Verify the 210 × 240 base and 104 × 122 back plate on paper at actual size. Transfer horn holes and strap locations using your exact parts. Coupon-test moving joints before cutting the full set. Start at ±0.5 mm on framing and ±0.25 mm at pivots. Leave 2 mm between unrelated moving rigid parts after assembly. Hand-fit where necessary.

## Parts and tools

- A1 is one Arduino Uno R3 with USB data cable, three 6 mm nylon spacers plus 0.2 mm shims if needed, three M3 low-profile through screws, washers and nuts. Check the screw length against your hardware, typically 18–20 mm. U1 is one 5 V HC-SR04 with a four-conductor harness.
- M1 to M4 are four FEETECH FS90 positional servos including their own horns and centre screws. Avoid continuous-rotation versions. Provide two horn fasteners per moving member matched to your actual horn holes, eight narrow nonstretch retaining straps, nonslip tape, extensions for the moving jaw and strain relief. Confirm travel and direction on each purchased servo.
- PS1 is a fully insulated low-voltage distribution block within a 52 × 23 × 20 envelope on the rear splice. Use a separate enclosed, regulated 5 V supply rated at least 4 A with current limiting, an accessible latching power disconnect, distribution and connectors rated for the supply. Fuse wiring to its smallest conductor rating. Use an off-the-shelf low-voltage assembly. No mains wiring is specified.
- CAM1 is an adjustable-focus UVC USB inspection camera, up to 8 mm diameter, on an adjustable clip. Check for focus around 160 mm before buying. A computer with two USB ports runs the camera companion and connects to the Uno.
- Use flat plywood for the base, back, braces and shelves, light basswood for arms and fingers, and lightweight square strip for the uprights. Laminate shims for fractional stock. Use removable foamboard covers with tabs. Use compliant foam for pads, boot and hand. Use a soft orange ball 40 mm across, at most 3 g. Hard balls can jam the grip.
- Also provide two bench clamps, a square, callipers, suitable wood glue, sandpaper, small pilot drill, two short wood screws for the spine, removable fasteners for the covers and a multimeter. Arrange a soft catch tray beyond the boot.

## Assembly datums

Face the robot. X is positive toward your right, Y up, Z forward toward you. The origin is on the underside of the base at its width centre, 80 mm forward of the rear edge. All triples below are X, Y, Z. Align the horn centres first. Use placement.csv to locate every part in the unpowered reference pose.

1. Drill the two Ø2.2 pilots in B1 and transfer to the bottom of B2. Use screws suited to the pilot and stock, with heads recessed flush. Glue B2 vertical at Z −24. Bond B3 on its top from Y 96 to 218. Bond B4 to their rear, bottom flush with the top of B1. Bond both B5 blocks between B1 and B4 and B6 atop B3. Add the R2 boot on the base at X 34 and stack R1 and R3 into the back plate. Check upright with a square while curing.
2. Orient B3 with the engraved face toward you. Its hole coordinates from the lower left are (71.06,105.16), (20.26,89.92), (20.26,61.98). These use three dimensioned holes on the Uno drawing. Print first and overlay the actual board. Check all spacers, the nearby S4 shelf and traces before drilling Ø3.2. Use low heads facing forward and insulating spacers behind B3. The board is on the rear with USB toward +X. Omit the guard until commissioning.
3. Fix U1 facing forward, centred at (0,238,−20.2). Clip its lower edge or attach with insulating pads so the transducers and pins stay clear. Fit the brow, cheeks and chin around it. Leave the lead exit open. Mount PS1 to the back of B4 at (0,124,−43).
4. Glue the three S shelves perpendicular to the front faces, rear edge Z −21. S1 and S4 centres are at X +35.7 and −35.7, Y 182.25. S3 overlaps the spine at X −13.7, Y 86.25. Glue each short brace below its shelf. Use the X and Y centres in placement.csv. Let the adhesive cure fully. If S3 flexes add a triangulated rear support before motion.
5. Place each FS90 on its long side with its output pointing outwards. Strap the case onto the tray over a thin nonslip layer. Wrap straps around the solid case and tray, clear of spline, lead and moving horn. Use a stop block if necessary. The nominal case plan is 23.2 × 12.5, fixing ear pitch 27.0, ear span 32.6. The nominal horn centre plane is 30.3 from the case bottom along the shaft. Shim to the following measured axes. M1 (+58,190,3), M3 (−36,94,3), M4 (−58,190,3). The section shown in the model includes the ears as part of the case.
6. Glue L2 across the underside of L1, L4 inside their corner and L3 above the outer end of L2. L3 uses a 3 mm plate plus a 0.75 shim. Check the lap joints against the placement table, reinforce the short overlap with a fillet and dry-load before attaching to M1. Strap M2 flat on L3 with output facing +Z. Its horn centre must be at (83,190,101) when the lift arm is level. Centre J1 at (29,155.5,101) beneath the opposite end of L2. Bond J3 and J4 to the inner edges at Y 142 and Z 101. The free gap should be 38 with both fingers vertical. The pads take up 1 mm each against a 40 mm foam ball. Trim for minimal compression.
7. With servos removed from the moving members, align L1, J2, K1 and W1 with the Locate marks at their respective pivots. Make a centre screw access hole matched to the screw head and use the actual horn as a jig for two fastening holes. Keep clearance to the case. If necessary use shorter screws or a different supplied horn. K2 sits forward of K1 and W2 below W1. Leave these four members detached until the electrical test below.
8. Fix the removable T1 stand at X 56, Z 101. Dimple T2 slightly to seat the ball at Y 142. The kick target is at (−39,26,53). Fix V1 at (80,156,−42), V2 across its top and V3 under the far end. Clip the camera at (56,287.5,176) pitched 27° from vertical toward −Z. Adjust it to see the orange ball past the palm. Route USB along the overhead arm and down the mast to the computer.
9. Install removable chest, head and back covers only after checks. Use thin tabs along the edges, allow access to the switch and leave gaps for wiring and ventilation. Never enclose a hot or stalled actuator.

## Wiring with power removed

A1 connects to the computer by USB. The camera uses a second host USB port. The computer sends target observations to A1 over serial. There is no video stream on an Uno pin.

| Device | Uno signal | Power and return |
| --- | --- | --- |
| M1 lift | D3 | PS1 positive and negative |
| M2 closing finger | D5 | PS1 positive and negative |
| M3 kick | D6 | PS1 positive and negative |
| M4 wave | D9 | PS1 positive and negative |
| U1 range | TRIG D10, ECHO D11 | A1 5V and GND |
| PS1 return | A1 GND | common negative, one ground tie |

Connect only servo power leads to the switched external 5 V rail. Never bridge its positive to the Arduino 5V or USB rail. Run motor return currents directly back to PS1. Verify each plug against its datasheet. Guide colours are illustrative. The FS90 sheet gives up to 0.8 A stall at 6 V for the listed variant. Four times that is 3.2 A as a sizing reference. Measure peak current at your 5 V supply and check every branch. Do not stall a servo to test it.

Route leads round the side edges with strain relief. Run M2 along L1 with a service loop at M1. Manually sweep the full range with the horn decoupled to check strain. With power off, check for shorts, polarity, ground continuity and separation of the two positive rails. Measure the regulated rail before connecting any servo. Keep an accessible physical cutoff. Detaching a servo removes holding torque. Support the arm before cutting power.

## Commissioning

1. Clamp the base. Keep hands, loose leads and faces clear. Support the beam. In Studio select Simulate, Arm, Target, Grip, Lift, Lower and Release in order. Wait between steps. Try Kick, Wave and Range separately. The simulated Target button stands in for the camera. The virtual ball moves with a joint as a position cue. This does not calculate force, slip, impact or trajectory.
2. Inspect Striker/Striker.ino. Install the Arduino AVR Boards core and Arduino Servo library. With motor power off, compile for Uno and upload by USB. Close Serial Monitor. The board starts disarmed. The command stream uses 115200 baud. A heartbeat is required every 1.8 seconds. Disarm and heartbeat loss detach all axes. A power cut can drop the load.
3. Use a Python 3 environment on the host. Install opencv-python and pyserial with python -m pip install opencv-python pyserial. Run python vision.py --self-test, then python vision.py --camera 0 --radius 42. Choose the correct camera index. Adjust the clip and radius in pixels so the guide circle matches the ball on its seat. Verify detection with and without a ball and with distractors in your actual lighting. An orange circle is a cue, never a safety sensor.
4. Begin with just one bare servo, no horn or load, on a current-limited supply. Run python vision.py --camera 0 --radius 42 --port YOUR_UNO_PORT. Replace the port and radius. A arms. X disarms. Esc exits. The host sends a heartbeat and observations only while it is running. No motion is triggered solely by a camera or sonar observation. Test loss of the host link unloaded. Verify with an independent power cutoff to hand.
5. The initial pulse is 1500 µs on lift, kick and wave. The grip starts open at 1680 µs. Centre the grip with a detected ball and G. Check physical positive direction with a temporary pointer before installing links. Adjust trim in microseconds and direction in the sketch per axis. Re-upload with power off. Start with reduced travel limits and one unloaded joint. Verify actual travel with a protractor. Disable power before fitting each horn to the closed, level reference geometry. Centre screws must be secure.
6. Verify each joint separately. Grip opens 18° outward. Lift rotates −24° about +X, raising the pick centre about 44 mm. Kick rotates −32° about +X before returning. Wave rotates −36° about +X before returning. Stop for rubbing, excessive current, buzzing or heat. The reference FS90 static stall rating at 4.8 V is 1.3 kg·cm. A 30 g moving load at a 10 cm centre of mass would impose 0.30 kg·cm statically. Weigh the actual assembly and measure its centre of mass. Stall torque is not a continuous rating. Check dynamic loads, bearing load and temperature on the bench.
7. With clearances confirmed, A arms, G grips a centred target, L lifts, D lowers, R releases. Test at low load and inspect pad compression. K moves the boot. W signals. The HC-SR04 reports changes of at least 4 cm between samples within the timeout. Verify it with a flat target and a ruler. Do not rely on it for human detection or as an interlock. X disarms. Disconnect servo power after testing.

## Record before iterating

Record the actual pulse and angle for each joint, current and rail sag under load, clearance at both stops, grip gap, lift height, range response, false camera detections, and cutoff behaviour. Check the fasteners and watch for case or glue movement. Physical results have not been measured for this reference design.

## Reference documents

- [FEETECH FS90 mechanical and electrical sheet](https://www.pololu.com/file/0J1435/FS90-specs.pdf)
- [Arduino UNO R3, board drawing on page 10](https://docs.arduino.cc/resources/datasheets/A000066-datasheet.pdf)
- [HC-SR04 timing and dimensions](https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf)
- [Adafruit servo power guidance](https://learn.adafruit.com/16-channel-pwm-servo-driver/hooking-it-up)
`;
