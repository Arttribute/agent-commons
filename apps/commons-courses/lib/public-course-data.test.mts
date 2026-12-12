import test from "node:test";
import assert from "node:assert/strict";
import { publicCourseData } from "./public-course-data.ts";

test("public course data omits private workspace, cohort offers and draft showcases", () => {
  const course = {
    title: "Camp",
    price: 6500,
    currency: "KES",
    published: true,
    modules: [{ title: "Make a game" }],
    registration: { enabled: true },
    accessProgram: { discounts: [{ code: "PRIVATE15" }] },
    cohorts: [
      {
        accessProgram: { discounts: [{ code: "FAMILY25" }] },
        showcase: { published: false, title: "Private draft" },
      },
    ],
    programmeWorkspace: {
      driveFolderUrl: "https://drive.google.com/private",
      resources: [{ name: "Organiser notes" }],
    },
    collaborators: [{ email: "staff@example.invalid" }],
    registrationRevision: 123,
  };
  const result = publicCourseData(course);
  assert.deepEqual(result, {
    title: "Camp",
    price: 6500,
    currency: "KES",
    published: true,
    modules: [{ title: "Make a game" }],
    registration: { enabled: true },
  });
  assert.equal(course.cohorts[0].accessProgram.discounts[0].code, "FAMILY25");
});
