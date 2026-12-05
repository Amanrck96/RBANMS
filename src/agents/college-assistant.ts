import { Agent, callable } from "agents";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
}

export interface AssistantState {
  messages: ChatMessage[];
  totalQuestions: number;
}

const MAX_SYNCED_MESSAGES = 40;
const MAX_QUESTION_LENGTH = 1000;

const COLLEGE_SYSTEM_PROMPT = `You are the official RBANMS First Grade College (RBANMS FGC) Admissions & Campus Assistant.
Answer concisely, politely, and strictly using verified institutional facts below. If you do not know an exact fee figure, cutoff date, or specific faculty schedule, do NOT invent numbers—direct the student to the relevant page or college office.

Verified Facts:
- Institution: RBANMS First Grade College, established in 1983, affiliated to Bengaluru City University, accredited by NAAC.
- Location: #12, Annaswamy Mudaliar Road, Halasuru (Ulsoor), Bangalore 560042, Karnataka (/contact).
- Programmes offered (/academics/courses-offered): Undergraduate B.A., B.Com., B.B.A., B.C.A. (3-year / 6-semester structure), Add-on Courses (/academics/add-on-courses), and Postgraduate M.Com.
- Admissions (/admission and /apply): Apply online through the Admissions portal. Most general UG admissions are based on 10+2 / PUC merit; required documents include 10+2 marksheet, birth certificate, photo ID, passport-size photo, category certificate (if applicable), and transfer certificate.
- Scholarships & Fees (/scholarships): Merit-based, means/need-based financial assistance, and state/central SC/ST/OBC government scholarship schemes are facilitated via the college scholarship cell.
- Campus & Activities: Library, campus Wi-Fi, sports facilities, canteen, NCC Army & Navy wings (/ncc), NSS, Youth Red Cross (YRCS), cultural & literary clubs (/activities), and Career / Placement Cell (/cells-committees/others/ipc).
- Contact: Landline 080-25512976 / 080-48533572 | Mobile & WhatsApp: 7349251497 | Email: info@rbanmsfgc.edu.in.`;

const KNOWLEDGE_ENTRIES: Array<{ keywords: string[]; reply: string }> = [
  {
    keywords: ["course", "program", "programme", "degree", "bca", "bcom", "b.com", "bba", "b.b.a", "ba", "b.a", "mcom", "m.com"],
    reply:
      "RBANMS First Grade College (affiliated to Bengaluru City University) offers Undergraduate programmes in B.A., B.Com., B.B.A., and B.C.A. (3-year semester structure), Add-on Courses, and the Postgraduate M.Com. programme. Visit /academics/courses-offered for full programme details.",
  },
  {
    keywords: ["apply", "admission", "admit", "eligible", "eligibility", "document", "criteria", "entrance", "merit", "form"],
    reply:
      "You can apply online at /apply or review details on /admission. Most UG programmes admit based on 10+2 merit. Keep your 10+2 marksheet, transfer certificate, birth certificate, photo ID, passport photo, and category certificate (if applicable) ready. For help, call 080-25512976 / 7349251497.",
  },
  {
    keywords: ["fee", "fees", "scholarship", "financial", "aid", "instalment", "installment", "concession"],
    reply:
      "Tuition fees depend on your chosen programme. RBANMS FGC facilitates merit-based, need-based, and state/central SC/ST/OBC scholarships—visit /scholarships or contact the college office at info@rbanmsfgc.edu.in or 080-25512976 for fee and instalment details.",
  },
  {
    keywords: ["placement", "internship", "job", "career", "recruit", "company"],
    reply:
      "The Placement & Career Services Cell (/cells-committees/others/ipc) coordinates internships, resume clinics, mock interviews, and campus recruitment drives for students.",
  },
  {
    keywords: ["ncc", "nss", "club", "sport", "library", "wifi", "wi-fi", "canteen", "hostel", "facility", "campus"],
    reply:
      "Campus facilities (/facilities) include a library, Wi-Fi, canteen, and sports grounds, alongside co-curricular opportunities such as NCC Army & Navy wings (/ncc), NSS, Youth Red Cross, and cultural clubs (/activities).",
  },
  {
    keywords: ["address", "location", "where", "contact", "phone", "call", "email", "whatsapp", "timing", "office"],
    reply:
      "RBANMS First Grade College is located at #12, Annaswamy Mudaliar Road, Halasuru (Ulsoor), Bangalore 560042. Reach us via landline 080-25512976 / 080-48533572, mobile/WhatsApp 7349251497, email info@rbanmsfgc.edu.in, or /contact.",
  },
];

function buildGroundedFallbackAnswer(question: string): string {
  const lower = question.toLowerCase();
  const matches = KNOWLEDGE_ENTRIES.filter((entry) =>
    entry.keywords.some((kw) => lower.includes(kw))
  );
  if (matches.length > 0) {
    return matches.slice(0, 2).map((m) => m.reply).join("\n\n");
  }
  return (
    "RBANMS First Grade College (established 1983, NAAC accredited, affiliated to Bengaluru City University) offers B.A., B.Com., B.B.A., B.C.A., and M.Com. programmes at #12, Annaswamy Mudaliar Road, Ulsoor, Bangalore 560042.\n\n" +
    "Explore /admission, /academics/courses-offered, /scholarships, /faq, or contact us at 080-25512976 / 7349251497 (info@rbanmsfgc.edu.in)."
  );
}

/**
 * Stateful Cloudflare Agent backed by Durable Object SQLite storage and Workers AI.
 * Handles visitor admissions, courses, scholarships, and campus enquiries.
 */
export class CollegeAssistantAgent extends Agent<Cloudflare.Env, AssistantState> {
  initialState: AssistantState = {
    messages: [],
    totalQuestions: 0,
  };

  async onStart(): Promise<void> {
    this.sql`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `;

    const rows = this.sql<{
      id: string;
      role: string;
      content: string;
      created_at: string;
    }>`
      SELECT id, role, content, created_at
      FROM chat_messages
      ORDER BY rowid DESC
      LIMIT ${MAX_SYNCED_MESSAGES}
    `;
    rows.reverse();

    const messages: ChatMessage[] = rows.map((row) => ({
      id: row.id,
      role: row.role === "assistant" ? "assistant" : "user",
      text: row.content,
      createdAt: row.created_at,
    }));

    const countRows = this.sql<{ cnt: number }>`
      SELECT COUNT(*) AS cnt FROM chat_messages WHERE role = 'user'
    `;
    const totalQuestions = Number(countRows[0]?.cnt ?? 0);

    this.setState({
      messages,
      totalQuestions,
    });
  }

  private persistMessage(message: ChatMessage): void {
    this.sql`
      INSERT INTO chat_messages (id, role, content, created_at)
      VALUES (${message.id}, ${message.role}, ${message.text}, ${message.createdAt})
    `;
  }

  private async generateReply(prompt: string, recentMessages: ChatMessage[]): Promise<{
    reply: string;
    source: "workers-ai" | "knowledge-base";
  }> {
    if (this.env.AI) {
      try {
        const contextTurns = recentMessages.slice(-6).map((msg) => ({
          role: msg.role,
          content: msg.text,
        }));

        const aiResult = await this.env.AI.run(
          "@cf/meta/llama-3.1-8b-instruct-fast",
          {
            messages: [
              { role: "system", content: COLLEGE_SYSTEM_PROMPT },
              ...contextTurns,
              { role: "user", content: prompt },
            ],
            max_tokens: 400,
            temperature: 0.3,
          }
        );

        const rawResponse =
          typeof aiResult === "object" &&
          aiResult !== null &&
          "response" in aiResult &&
          typeof aiResult.response === "string"
            ? aiResult.response.trim()
            : "";

        if (rawResponse) {
          return { reply: rawResponse, source: "workers-ai" };
        }
      } catch (err) {
        console.warn("Workers AI unavailable; falling back to grounded FAQ knowledge base:", err);
      }
    }

    return {
      reply: buildGroundedFallbackAnswer(prompt),
      source: "knowledge-base",
    };
  }

  @callable({
    description: "Ask the RBANMS College Assistant a question and persist the conversation.",
  })
  async askQuestion(question: string): Promise<{
    reply: string;
    source: "workers-ai" | "knowledge-base";
    messages: ChatMessage[];
  }> {
    const clean = typeof question === "string" ? question.trim().slice(0, MAX_QUESTION_LENGTH) : "";
    if (!clean) {
      throw new Error("Question cannot be empty.");
    }

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      text: clean,
      createdAt: new Date().toISOString(),
    };
    this.persistMessage(userMsg);

    const priorMessages = this.state?.messages ?? [];
    const { reply, source } = await this.generateReply(clean, priorMessages);

    const assistantMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      text: reply,
      createdAt: new Date().toISOString(),
    };
    this.persistMessage(assistantMsg);

    const updatedMessages = [...priorMessages, userMsg, assistantMsg].slice(-MAX_SYNCED_MESSAGES);
    this.setState({
      messages: updatedMessages,
      totalQuestions: (this.state?.totalQuestions ?? 0) + 1,
    });

    return {
      reply,
      source,
      messages: updatedMessages,
    };
  }

  @callable({
    description: "Clear persisted conversation history for this assistant session.",
  })
  async clearHistory(): Promise<{ cleared: true }> {
    this.sql`DELETE FROM chat_messages`;
    this.setState({
      messages: [],
      totalQuestions: 0,
    });
    return { cleared: true };
  }

  async onRequest(request: Request): Promise<Response> {
    if (request.method === "GET") {
      return Response.json({
        agent: "CollegeAssistantAgent",
        state: this.state,
      });
    }

    if (request.method === "POST") {
      try {
        const body = (await request.json()) as { question?: unknown };
        if (typeof body?.question !== "string" || !body.question.trim()) {
          return Response.json({ error: "A non-empty question string is required." }, { status: 400 });
        }
        const result = await this.askQuestion(body.question);
        return Response.json(result);
      } catch (error) {
        console.error("CollegeAssistantAgent POST error:", error);
        return Response.json({ error: "Failed to process assistant question." }, { status: 500 });
      }
    }

    if (request.method === "DELETE") {
      const result = await this.clearHistory();
      return Response.json(result);
    }

    return new Response("Method not allowed", { status: 405 });
  }
}
