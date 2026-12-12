/** Public course responses must not serialize educator operations or offers. */
export function publicCourseData<T extends Record<string, unknown>>(course: T) {
  const {
    accessProgram: _offers,
    cohorts: _cohorts,
    collaborators: _staff,
    registrationRevision: _revision,
    programmeWorkspace: _workspace,
    ...publicCourse
  } = course;
  return publicCourse;
}
