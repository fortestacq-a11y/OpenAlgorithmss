import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import * as dotenv from 'dotenv';
import { ClerkExpressWithAuth } from '@clerk/clerk-sdk-node';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { User } from './models/User';
import { ChatMessage } from './models/ChatMessage';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// MongoDB Connection
if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is missing in .env');
} else {
  mongoose.connect(process.env.MONGODB_URI)
    .then(() => console.log('Connected to MongoDB'))
    .catch((err) => console.error('MongoDB connection error:', err));
}

// Routes
app.get('/api/health', (req, res) => {
  res.json({ message: 'Server is running' });
});

// Example of a protected route using Clerk
// @ts-ignore
app.get('/api/user-data', ClerkExpressWithAuth(), (req, res) => {
  // @ts-ignore
  const auth = req.auth;
  res.json({ message: 'Success', userId: auth?.userId });
});

// Sync User Data
// @ts-ignore
app.post('/api/users/sync', ClerkExpressWithAuth(), async (req, res) => {
  // @ts-ignore
  const { userId } = req.auth;
  const { email, name, imageUrl } = req.body;

  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  try {
    const user = await User.findOneAndUpdate(
      { clerkId: userId },
      { 
        email, 
        name, 
        imageUrl,
        lastActive: new Date()
      },
      { upsert: true, new: true }
    );
    res.json({ message: "User synced", user });
  } catch (error) {
    console.error("Sync Error:", error);
    res.status(500).json({ error: "Failed to sync user" });
  }
});

// AI Chat Route
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;

// @ts-ignore
app.post('/api/chat', ClerkExpressWithAuth(), async (req, res) => {
  // @ts-ignore
  const { userId } = req.auth;
  const { message, context } = req.body;

  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  if (!OPENROUTER_API_KEY) return res.status(500).json({ error: "OpenRouter API Key is missing" });

  try {
    // 1. Fetch recent history from DB for this specific user
    const recentHistory = await ChatMessage.find({ userId })
      .sort({ timestamp: -1 })
      .limit(10);
    
    const formattedHistory = recentHistory.reverse().map(msg => ({
      role: msg.role,
      content: msg.content
    }));

    // 2. Call OpenRouter with refined System Prompt
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://openalgorithms.local",
        "X-Title": "Open Algorithms Assistant",
      },
      body: JSON.stringify({
        "model": "arcee-ai/trinity-large-preview:free",
        "messages": [
          {
            "role": "system",
            "content": `You are a strict, ultra-concise assistant for "Open Algorithms".
            - Current Context: ${context || "General"}.
            - RULE 1: Direct answers ONLY. No conversational filler (e.g., skip "I'd be happy to help", "Here is your answer").
            - RULE 2: If the user says "hey", just say "Hello" or "Hi". 
            - RULE 3: Keep technical explanations extremely dense and brief.`
          },
          ...formattedHistory,
          { "role": "user", "content": message }
        ],
      })
    });

    if (!response.ok) {
      const errorData = await response.text();
      console.error("OpenRouter Error Details:", errorData);
      throw new Error(`OpenRouter returned ${response.status}`);
    }

    const data = (await response.json()) as any;
    const aiReply = data.choices[0].message.content;

    // 3. Save User message and AI reply to MongoDB
    await ChatMessage.create([
      { userId, role: 'user', content: message, context },
      { userId, role: 'assistant', content: aiReply, context }
    ]);
    
    res.json({ reply: aiReply });
  } catch (error: any) {
    console.error("Chat Persistence Error:", error);
    res.status(500).json({ error: "Failed to process chat" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
