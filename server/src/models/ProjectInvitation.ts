import mongoose, { Document, Schema } from "mongoose";

export interface IProjectInvitation extends Document {
  tokenHash: string;
  projectId: string;
  email: string;
  domain: string | null;
  invitedBy: string;
  expiresAt: Date;
  acceptedAt?: Date;
}

const ProjectInvitationSchema = new Schema<IProjectInvitation>({
  tokenHash: { type: String, required: true, unique: true },
  projectId: { type: String, required: true, index: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  domain: { type: String, default: null },
  invitedBy: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  acceptedAt: { type: Date, default: null },
}, { timestamps: true });

export default mongoose.model<IProjectInvitation>("ProjectInvitation", ProjectInvitationSchema);
