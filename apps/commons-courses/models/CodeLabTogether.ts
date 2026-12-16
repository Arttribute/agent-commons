import mongoose, { Schema, type Model } from "mongoose";
import type { Project } from "@/lib/code-lab/project";
import type { Cursor, ShareMode } from "@/lib/code-lab/together";

type Board = {
  _id: string;
  owner: string;
  lesson?: string;
  workspace?: string;
  mode: ShareMode;
  rev: number;
  project: Project;
};
const board = new Schema<Board>(
  {
    _id: String,
    owner: { type: String, required: true },
    lesson: String,
    workspace: String,
    mode: String,
    rev: Number,
    project: Schema.Types.Mixed,
  },
  { timestamps: true, minimize: false },
);
export const SharedBoard =
  (mongoose.models.SharedBoard as Model<Board>) ||
  mongoose.model<Board>("SharedBoard", board);

// Only an active tab can signal another tab in the same board. Expired
// handshakes are ignored immediately, independently of TTL cleanup.
type Member = {
  _id: string;
  room: string;
  user: string;
  name: string;
  expires: Date;
  cursor?: Cursor;
  signals?: Record<string, RTCSessionDescriptionInit>;
};
const member = new Schema<Member>({
  _id: String,
  room: String,
  user: String,
  name: String,
  expires: Date,
  cursor: Schema.Types.Mixed,
  signals: Schema.Types.Mixed,
});
member.index({ room: 1, expires: 1 });
member.index({ expires: 1 }, { expireAfterSeconds: 0 });
export const BoardMember =
  (mongoose.models.BoardMember as Model<Member>) ||
  mongoose.model<Member>("BoardMember", member);
