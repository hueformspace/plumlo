// Redo: pick the weakest answer from a practice interview, then score a retry of it.
// mode "pick":  { transcript, jobDescription, language } -> { num, question, answer, score, why }
// mode "score": { question, oldAnswer, newAnswer, oldScore, jobDescription, language } -> { after, note }

function firstJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch (e) { return null; }
}

async function ask(prompt) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 600,
      messages: [{ role: 'user', content: prompt }]
    })
  });
  const data = await response.json();
  return firstJson((data.content && data.content[0] && data.content[0].text) || '');
}

const clip = (s, n) => String(s || '').slice(0, n);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = req.body || {};
  const language = body.language && body.language !== 'English' ? body.language : '';
  const jd = clip(body.jobDescription, 6000);
  if (!jd) return res.status(400).json({ error: 'Missing jobDescription' });

  try {
    if (body.mode === 'pick') {
      const transcript = clip(body.transcript, 30000);
      if (!transcript) return res.status(400).json({ error: 'Missing transcript' });
      const out = await ask(`You are an expert interview coach. Below is a practice interview transcript and the job description.

Find the single weakest ANSWERED question: the one where the candidate's answer would score lowest on a 0 to 100 scale for this role. Rules:
- Only consider questions the candidate actually answered with real content. Skip unanswered questions and any answer cut off by a "[Session note:" line.
- Copy the question exactly as Alex asked it, but drop any thank-you or comment before it, so it reads as one clean question.
- "answer" is the candidate's full answer to that question, joined into one paragraph.
- "why" is one short sentence, under 25 words, naming the single most important thing the answer needed, said as what to add, not as a recap of what went wrong. Example of the tone: "It needed one step you would take yourself before bringing in a manager." Plain words, no dashes.
${language ? '- Write "question" and "why" in ' + language + '.' : ''}
- If no question was answered with real content, return {"num":0}.

Return only JSON, nothing else:
{"num": <question number, 0 for the opening question about the candidate>, "question": "...", "answer": "...", "score": <0-100>, "why": "..."}

JOB DESCRIPTION:
${jd}

TRANSCRIPT:
${transcript}`);
      if (!out || !out.question || typeof out.score !== 'number') return res.status(200).json({ num: 0 });
      return res.status(200).json({
        num: out.num,
        question: clip(out.question, 600),
        answer: clip(out.answer, 4000),
        score: Math.max(0, Math.min(100, Math.round(out.score))),
        why: clip(out.why, 300)
      });
    }

    if (body.mode === 'score') {
      const question = clip(body.question, 600);
      const newAnswer = clip(body.newAnswer, 6000);
      const oldScore = Number(body.oldScore);
      if (!question || !newAnswer || !Number.isFinite(oldScore)) return res.status(400).json({ error: 'Missing fields' });
      const out = await ask(`You are an expert interview coach. A candidate retried one practice interview question. Score the NEW answer on a 0 to 100 scale for this role, using the same standard that gave the first answer ${oldScore}.

Be honest. The score can go down, stay the same, or go up. Never award points for things that did not happen. A very short or off-topic answer scores low.

"note" is one or two short sentences, under 40 words total: what got better (or worse) compared to the first answer, then the one thing to fix next. If the score stayed the same or went down, blame the run, not the person: open kindly, name what changed or dropped out, and give one step to add. Example of the tone: "Rougher run this time. The example from your first try dropped out. Keep it and add one step you would take." Only describe things that actually happened in the two answers. Plain words, no dashes, speak to the candidate as "you".${language ? ' Write "note" in ' + language + '.' : ''}

Return only JSON, nothing else:
{"after": <0-100>, "note": "..."}

JOB DESCRIPTION:
${jd}

QUESTION:
${question}

FIRST ANSWER (scored ${oldScore}):
${clip(body.oldAnswer, 4000)}

NEW ANSWER:
${newAnswer}`);
      if (!out || typeof out.after !== 'number') return res.status(502).json({ error: 'Scoring failed' });
      return res.status(200).json({ after: Math.max(0, Math.min(100, Math.round(out.after))), note: clip(out.note, 400) });
    }

    return res.status(400).json({ error: 'Unknown mode' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Redo failed' });
  }
}
