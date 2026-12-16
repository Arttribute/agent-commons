export type StudioDirectory = {
  courses: {
    slug: string;
    title: string;
    ownerName: string;
    published: boolean;
  }[];
  lessons: {
    id: string;
    title: string;
    courseTitle: string;
    ownerName: string;
    ownedByMe: boolean;
    live: boolean;
    manages: boolean;
  }[];
};
