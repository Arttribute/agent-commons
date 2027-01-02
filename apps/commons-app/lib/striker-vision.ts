// Shipped as source in the bench ZIP. No browser camera or serial access.
export const vision = String.raw`"""Striker 1. USB camera alignment and supervised bench commands.
Start without --port. A detected target alone never actuates the robot.
"""
import argparse
import math
import time

import cv2
import numpy as np


def observe(frame, centre, radius):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    mask = cv2.inRange(hsv, (2, 120, 95), (22, 255, 255))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for shape in sorted(contours, key=cv2.contourArea, reverse=True):
        (x, y), size = cv2.minEnclosingCircle(shape)
        if not 0.65 * radius < size < 1.35 * radius:
            continue
        if cv2.contourArea(shape) < 0.62 * math.pi * size ** 2:
            continue
        if math.dist(centre, (x, y)) < 0.28 * radius:
            return True
    return False


def self_test():
    for x, color, expected in [(160, (20, 110, 240), True),
                               (208, (20, 110, 240), False),
                               (160, (160, 20, 30), False),
                               (160, (0, 0, 0), False)]:
        image = np.zeros((240, 320, 3), dtype=np.uint8)
        cv2.circle(image, (x, 120), 24, color, -1)
        assert observe(image, (160, 120), 24) == expected
    print("4 synthetic image checks passed")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--port", help="Serial device for supervised bench motion")
    p.add_argument("--camera", type=int, default=0)
    p.add_argument("--radius", type=int, default=42, help="Ball radius in pixels")
    args = p.parse_args()
    if args.self_test:
        self_test()
        return
    camera = cv2.VideoCapture(args.camera)
    link = None
    message = "Preview only"
    try:
        if not camera.isOpened():
            raise RuntimeError("Cannot open the selected camera")
        if args.port:
            import serial
            link = serial.Serial(args.port, 115200, timeout=0, write_timeout=0.25)
            time.sleep(2)
            link.reset_input_buffer()
            link.write(b"x")
            message = "Disarmed"
        window = "Striker"
        cv2.namedWindow(window)
        last = 0
        previous = ""
        streak = 0
        while True:
            ok, frame = camera.read()
            if not ok:
                raise RuntimeError("No camera frame")
            h, w = frame.shape[:2]
            centre = (w // 2, h // 2)
            visible = observe(frame, centre, args.radius)
            streak = streak + 1 if visible else 0
            locked = streak >= 5
            if link and time.monotonic() - last > 0.25:
                last = time.monotonic()
                link.write(b".t" if locked else b".n")
                previous += link.read(link.in_waiting).decode("ascii", errors="ignore")
                while "\n" in previous:
                    message, previous = previous.split("\n", 1)
                    message = message.strip()
            color = (60, 205, 90) if locked else (135, 145, 240)
            cv2.circle(frame, centre, args.radius, color, 2)
            for i, line in enumerate([message, "Target" if locked else "Align orange ball",
                                      "A arm | X disarm | G grip | L lift | D lower",
                                      "R release | K kick | W wave | Esc exit"]):
                cv2.putText(frame, line, (12, 22 + i * 22), cv2.FONT_HERSHEY_SIMPLEX,
                            0.54, color, 2)
            cv2.imshow(window, frame)
            key = cv2.waitKey(20) & 255
            if key == 27 or cv2.getWindowProperty(window, cv2.WND_PROP_VISIBLE) < 1:
                break
            if link and chr(key).lower() in "axgldrkw":
                c = chr(key).lower()
                if c == "g" and not locked:
                    message = "No centred target"
                else:
                    link.write(c.encode("ascii"))
    finally:
        camera.release()
        cv2.destroyAllWindows()
        if link:
            try:
                link.write(b"x")
            finally:
                link.close()


if __name__ == "__main__":
    main()
`;
