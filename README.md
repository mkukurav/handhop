# 🐰 HandHop

**Learn the ASL alphabet by playing a game. Your webcam checks every sign.**

### ▶ [Play HandHop](https://mkukurav.github.io/handhop/)

🎬 **[Watch the demo video](https://mkukurav.github.io/handhop/media/handhop-demo.mp4)** (3½ min)

Works in Chrome, Edge, Firefox or Safari on a laptop with a webcam. No install and no account needed, and your video never leaves your device.

---

## Why we built it

If you want to learn sign language today, you've basically got two options. You can pay for classes, which are expensive and only meet once in a while, so you don't get much practice. Or you can teach yourself on YouTube, which is free, but nobody tells you if you're signing it right. Either way, drilling the alphabet over and over gets boring fast.

So we built **HandHop**. It uses your webcam and a computer vision model to give you real-time feedback on your signs, all inside a game.

## How to play

### 🏃 Play

Hop the bunny runs across the screen, and crates roll toward Hop, each with a letter on it. **Sign the letter to make Hop jump.** Sign it in time and Hop clears the crate. Too slow and Hop bumps into it. Three bumps and the run is over.

- **Signs:** the alphabet (A–Z), basic signs (*hello, thank you, please, sorry, yes, no*), or everything mixed together.
- **Speed:** Easy, Normal or Hard. Harder levels move faster from the start and keep speeding up as you go.
- **After a run:** you'll see your score, your best streak and the signs that got past you. One click sends those signs to Practice.
- **Music:** pick a soundtrack in Settings (⚙︎). *Drive*, *Chill*, *Quest* or *Bouncy*.

### ✋ Practice

When you want to slow down, Practice shows one sign at a time. Tap **Show me how** to see the handshape, or an animation for signs that move. Then try it in front of your camera. A green ✓ means you got it. A red ✕ with a shake means try again. You can drill the alphabet, the basic signs, the easily confused **look-alikes** (A S T M N E U V R), or just the signs you missed in your last game. **Browse all signs** opens a picture gallery of everything HandHop knows.

### 🧪 Train

HandHop works out of the box, but you can record your own examples so it recognises *your* hands better. This is also where we tune the recogniser.

## What HandHop understands

- **All 26 letters**, including **J** and **Z**, which are drawn in the air. A yellow trail follows your fingertip so you can see the motion.
- **Six first signs:** *hello, thank you, please, sorry, yes, no*.

## How it works

HandHop runs Google's [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) hand tracker right in your browser, which finds 21 points on your hand about 30 times a second. From those points it measures things like which fingers are bent, where your thumb sits and which way your hand is pointing, then compares that against a description of each letter. For **J**, **Z** and the word signs, it also watches how your hand moves over the last couple of seconds.

All of this happens on your computer: no video is uploaded. If HandHop struggles with your hands, record your own examples of the letters in the **Train** tab and it will learn from them.

## Team

Built by **Michael Kukura** and **Arjun Bahel** for 15.S23 AI Builder Space at MIT, Fall 2026.
