// server/src/models/Project.ts
import mongoose, { Document, Schema } from "mongoose";

export interface IProjectMember {
  _id?: mongoose.Types.ObjectId;
  id?: string;
  userId?: string;
  email?: string;
  name: string;
  domain?: string;
  role?: "owner" | "editor";
}

export interface IProject extends Document {
  name: string;
  description?: string;
  createdBy: string;
  ownerId: string;
  members: IProjectMember[];
  createdAt: Date;
  updatedAt: Date;
}

const ProjectMemberSchema = new Schema<IProjectMember>({
  userId: { type: String, default: null },
  email: { type: String, lowercase: true, trim: true, default: null },
  name: { type: String, required: true },
  domain: { type: String, default: null },
  role: { type: String, enum: ["owner", "editor"], default: "editor" },
}, { _id: true });

const ProjectSchema = new Schema<IProject>({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  createdBy: { type: String, default: "unknown" },
  ownerId: { type: String, required: true, index: true },
  members: [ProjectMemberSchema],
}, { timestamps: true });

export default mongoose.model<IProject>("Project", ProjectSchema);