import mongoose, { Schema } from "mongoose";
import type { Work, Feedback } from "@/lib/code-lab/project";

interface CodeLabWork {
  workspaceId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  name: string;
  draft: Work;
  submitted?: Work;
  submittedAt?: Date;
  output?: string;
  feedback?: Feedback;
}

// Keep the submitted snapshot stable while the learner works on a new draft.
const schema = new Schema<CodeLabWork>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "LabWorkspace",
      required: true,
    },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true },
    draft: { type: Schema.Types.Mixed, required: true },
    submitted: Schema.Types.Mixed,
    output: String,
    submittedAt: Date,
    feedback: Schema.Types.Mixed,
  },
  { timestamps: true },
);
schema.index({ workspaceId: 1, userId: 1 }, { unique: true });
schema.index({ workspaceId: 1, submittedAt: -1 });
export default (mongoose.models.CodeLabWork as mongoose.Model<CodeLabWork>) ||
  mongoose.model<CodeLabWork>("CodeLabWork", schema);
