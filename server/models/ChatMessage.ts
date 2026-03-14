import mongoose from 'mongoose';

const ChatMessageSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  role: { type: String, enum: ['user', 'assistant', 'system'], required: true },
  content: { type: String, required: true },
  context: { type: String }, // e.g., the algorithm name
  timestamp: { type: Date, default: Date.now }
}, { timestamps: true });

// Limit history retrieval by indexing timestamp
ChatMessageSchema.index({ userId: 1, timestamp: -1 });

export const ChatMessage = mongoose.model('ChatMessage', ChatMessageSchema);
