import mongoose, { Document, Schema } from "mongoose";

export interface ISharedWorkspaceFile extends Document {
  projectId: string;
  domain: string;
  path: string;
  content: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const SharedWorkspaceFileSchema = new Schema<ISharedWorkspaceFile>({
  projectId: { type: String, required: true },
  domain: { type: String, required: true },
  path: { type: String, required: true },
  content: { type: String, default: "" },
  updatedBy: { type: String, required: true },
}, { timestamps: true });

SharedWorkspaceFileSchema.index({ projectId: 1, domain: 1, path: 1 }, { unique: true });

export default mongoose.model<ISharedWorkspaceFile>("SharedWorkspaceFile", SharedWorkspaceFileSchema);
