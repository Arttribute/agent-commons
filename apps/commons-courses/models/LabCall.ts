import mongoose, { Schema } from "mongoose";

// Only the WebRTC handshake is stored. The media goes directly between browsers.
type Call = {
  workspaceId: mongoose.Types.ObjectId;
  learnerId: mongoose.Types.ObjectId;
  name: string;
  key: string;
  offer: string;
  answer?: string;
  educatorId?: mongoose.Types.ObjectId;
  educatorName?: string;
  expiresAt: Date;
  revision: number;
};
const schema = new Schema<Call>({
  workspaceId: { type: Schema.Types.ObjectId, required: true },
  learnerId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true },
  key: { type: String, required: true },
  educatorId: Schema.Types.ObjectId,
  educatorName: String,
  offer: { type: String, required: true },
  answer: String,
  revision: { type: Number, required: true },
  expiresAt: { type: Date, required: true },
});
schema.index({ workspaceId: 1, learnerId: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default (mongoose.models.LabCall as mongoose.Model<Call>) ||
  mongoose.model<Call>("LabCall", schema);
