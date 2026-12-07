import { SchemaType, type Schema } from "@google/generative-ai";
import { getQuestionTeacherSupport, hasCompleteTeacherSupport } from "./question-teacher-support";
import type { SubjectQuestionType } from "./subject-policy";

export interface SourceChunk {
  id: string; // e.g. "C1", "C2"
  index: number;
  text: string;
  charStart: number;
  charEnd: number;
}

export interface SourceCitation {
  chunkId: string;
  quote: string;
  verified?: boolean;
}

export interface ValidationRejection {
  index: number;
  reasons: string[];
}

export interface ValidationStats {
  totalRaw: number;
  validCount: number;
  rejectedCount: number;
  duplicateCount: number;
  ungroundedCount: number;
}

export interface ValidationBatchResult {
  valid: Record<string, any>[];
  rejected: ValidationRejection[];
  stats: ValidationStats;
}

/**
 * Light RAG chunker: splits source material (lesson notes, textbook chapter, PDF/Word text)
 * into indexed semantic chunks [C1], [C2]... without requiring an external Vector DB.
 */
export function chunkSourceDocument(
  rawText: string,
  options?: { maxChunkChars?: number; maxChunks?: number }
): SourceChunk[] {
  const maxChunkChars = options?.maxChunkChars ?? 850;
  const maxChunks = options?.maxChunks ?? 24;

  const cleaned = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!cleaned) return [];

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: SourceChunk[] = [];
  let buffer = "";
  let cursor = 0;
  let chunkStart = 0;

  const pushChunk = (text: string, start: number, end: number) => {
    const trimmed = text.trim();
    if (!trimmed || chunks.length >= maxChunks) return;
    const idx = chunks.length + 1;
    chunks.push({
      id: `C${idx}`,
      index: idx,
      text: trimmed,
      charStart: start,
      charEnd: end,
    });
  };

  for (const para of paragraphs) {
    if (chunks.length >= maxChunks) break;

    // If a single paragraph is larger than maxChunkChars, split by sentences.
    if (para.length > maxChunkChars) {
      if (buffer) {
        pushChunk(buffer, chunkStart, cursor);
        buffer = "";
      }
      const sentences = para.split(/(?<=[.!?。])\s+/);
      let sub = "";
      let subStart = cursor;
      for (const s of sentences) {
        if (chunks.length >= maxChunks) break;
        if (sub && sub.length + s.length + 1 > maxChunkChars) {
          pushChunk(sub, subStart, subStart + sub.length);
          subStart += sub.length + 1;
          sub = s;
        } else {
          sub = sub ? `${sub} ${s}` : s;
        }
      }
      if (sub && chunks.length < maxChunks) {
        pushChunk(sub, subStart, subStart + sub.length);
      }
      cursor += para.length + 2;
      chunkStart = cursor;
      continue;
    }

    if (buffer && buffer.length + para.length + 2 > maxChunkChars) {
      pushChunk(buffer, chunkStart, cursor);
      buffer = para;
      chunkStart = cursor;
    } else {
      if (!buffer) chunkStart = cursor;
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
    cursor += para.length + 2;
  }

  if (buffer && chunks.length < maxChunks) {
    pushChunk(buffer, chunkStart, cursor);
  }

  return chunks;
}

/**
 * Formats indexed chunks for grounded prompt injection.
 */
export function buildGroundedContextBlock(chunks: SourceChunk[], documentName?: string): string {
  if (!chunks.length) return "";
  const header = documentName
    ? `TÀI LIỆU NGUỒN GỐC ("${documentName.slice(0, 120)}") — CHỈ ĐƯỢC SINH CÂU HỎI TỪ NỘI DUNG DƯỚI ĐÂY:`
    : "TÀI LIỆU NGUỒN GỐC — CHỈ ĐƯỢC SINH CÂU HỎI TỪ NỘI DUNG DƯỚI ĐÂY:";

  const body = chunks.map((c) => `[${c.id}] ${c.text}`).join("\n\n");
  return `${header}
=== BẮT ĐẦU TÀI LIỆU ===
${body}
=== KẾT THÚC TÀI LIỆU ===

QUY TẮC BÁM SÁT TÀI LIỆU (BẮT BUỘC):
1. Mọi dữ kiện, khái niệm và đáp án đúng PHẢI có căn cứ trực tiếp trong tài liệu trên. TUYỆT ĐỐI KHÔNG tự bịa thông tin ngoài tài liệu.
2. Mỗi câu hỏi BẮT BUỘC có trường "sourceCitation": { "chunkId": "C1", "quote": "trích dẫn ngắn nguyên văn từ đoạn nguồn" }.
3. Phân bố đều câu hỏi trên nhiều đoạn [C1]..[C${chunks.length}] nếu tài liệu có nhiều đoạn.`;
}

/**
 * Gemini Structured Output Schema (responseSchema) to lock output format at generation time.
 */
export function buildGeminiExamResponseSchema(
  expectedType: SubjectQuestionType,
  options?: { grounded?: boolean }
): Schema {
  const teacherSupportSchema: Schema = {
    type: SchemaType.OBJECT,
    properties: {
      hint: { type: SchemaType.STRING, description: "Gợi ý ngắn giúp học sinh tự định hướng" },
      solution: { type: SchemaType.STRING, description: "Lời giải chi tiết và lý do chọn đáp án đúng" },
      teachingNotes: { type: SchemaType.STRING, description: "Lưu ý sư phạm hoặc lỗi sai thường gặp" },
    },
    required: ["hint", "solution", "teachingNotes"],
  };

  const baseProperties: Record<string, Schema> = {
    type: {
      type: SchemaType.STRING,
      description: `Loại câu hỏi, bắt buộc là ${expectedType}`,
    },
    text: {
      type: SchemaType.STRING,
      description: "Nội dung câu hỏi rõ ràng, đầy đủ",
    },
    bloomLevel: {
      type: SchemaType.STRING,
      description: "Mức độ nhận thức: REMEMBER, UNDERSTAND, APPLY hoặc ANALYZE",
    },
    teacherSupport: teacherSupportSchema,
  };

  const requiredFields = ["type", "text", "teacherSupport"];

  if (expectedType === "MULTIPLE_CHOICE") {
    baseProperties.options = {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.STRING },
      description: "Chính xác 4 phương án trả lời khác nhau",
    };
    baseProperties.correct = {
      type: SchemaType.INTEGER,
      description: "Chỉ số đáp án đúng từ 0 đến 3",
    };
    requiredFields.push("options", "correct");
  } else if (expectedType === "TRUE_FALSE_CLUSTER") {
    baseProperties.options = {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.STRING },
      description: "Chính xác 4 phát biểu a, b, c, d khác nhau",
    };
    baseProperties.correctAnswers = {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.BOOLEAN },
      description: "Chính xác 4 giá trị true/false tương ứng",
    };
    requiredFields.push("options", "correctAnswers");
  } else {
    baseProperties.correctAnswers = {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.STRING },
      description: "Danh sách đáp án ngắn đúng",
    };
    requiredFields.push("correctAnswers");
  }

  if (options?.grounded) {
    baseProperties.sourceCitation = {
      type: SchemaType.OBJECT,
      properties: {
        chunkId: { type: SchemaType.STRING, description: "Mã đoạn nguồn, ví dụ C1" },
        quote: { type: SchemaType.STRING, description: "Trích dẫn nguyên văn từ đoạn nguồn" },
      },
      required: ["chunkId", "quote"],
    };
    requiredFields.push("sourceCitation");
  }

  return {
    type: SchemaType.ARRAY,
    items: {
      type: SchemaType.OBJECT,
      properties: baseProperties,
      required: requiredFields,
    },
  };
}

/**
 * Normalizes Vietnamese/Latin text into lowercase alphanumeric word tokens for deterministic checks.
 */
export function normalizeForComparison(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/^[a-d]\s*[.):-]\s*/i, "") // Strip leading "A. ", "B) " prefixes
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text: string): Set<string> {
  const norm = normalizeForComparison(text);
  if (!norm) return new Set();
  return new Set(norm.split(" ").filter((w) => w.length >= 2));
}

/**
 * Jaccard similarity on word tokens (0..1) for deterministic duplicate detection.
 */
export function computeTokenJaccard(a: string, b: string): number {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Verifies deterministically that an AI-provided citation actually appears in the source chunks.
 */
export function verifyCitationAgainstChunks(
  citation: unknown,
  chunks: SourceChunk[]
): { ok: boolean; normalized?: SourceCitation; reason?: string } {
  if (!chunks.length) return { ok: true };
  if (!citation || typeof citation !== "object") {
    return { ok: false, reason: "Thiếu sourceCitation (trích dẫn nguồn tài liệu)." };
  }

  const raw = citation as Record<string, unknown>;
  const chunkId = String(raw.chunkId || "")
    .trim()
    .replace(/^\[|\]$/g, "")
    .toUpperCase();
  const quote = String(raw.quote || "").trim();

  if (!chunkId) {
    return { ok: false, reason: "Thiếu mã đoạn nguồn (chunkId)." };
  }
  if (quote.length < 8) {
    return { ok: false, reason: "Trích dẫn nguồn (quote) quá ngắn hoặc rỗng." };
  }

  const targetChunk = chunks.find((c) => c.id.toUpperCase() === chunkId);
  if (!targetChunk) {
    return { ok: false, reason: `Mã đoạn nguồn ${chunkId} không tồn tại trong tài liệu.` };
  }

  const normQuote = normalizeForComparison(quote);
  const normChunk = normalizeForComparison(targetChunk.text);

  // Fast exact substring check
  if (normQuote.length >= 8 && normChunk.includes(normQuote)) {
    return { ok: true, normalized: { chunkId: targetChunk.id, quote, verified: true } };
  }

  // Fallback token overlap check (>= 55% of quote tokens present in target chunk)
  const quoteTokens = tokenize(quote);
  const chunkTokens = tokenize(targetChunk.text);
  if (quoteTokens.size > 0) {
    let matched = 0;
    for (const t of quoteTokens) {
      if (chunkTokens.has(t)) matched++;
    }
    const coverage = matched / quoteTokens.size;
    if (coverage >= 0.55) {
      return { ok: true, normalized: { chunkId: targetChunk.id, quote, verified: true } };
    }
  }

  return {
    ok: false,
    reason: `Trích dẫn không khớp nội dung đoạn ${targetChunk.id} (nghi ngờ AI tự bịa trích dẫn).`,
  };
}

/**
 * Deterministic post-validation gate (inspired by Carevia validation pipeline):
 * Filters and validates every generated question in pure code before allowing persistence.
 */
export function validateAndFilterAiQuestions(
  rawList: unknown[],
  expectedType: SubjectQuestionType,
  options?: {
    existingQuestions?: Array<{ text?: string }>;
    sourceChunks?: SourceChunk[];
    requireTeacherSupport?: boolean;
    duplicateThreshold?: number;
  }
): ValidationBatchResult {
  const requireSupport = options?.requireTeacherSupport ?? true;
  const duplicateThreshold = options?.duplicateThreshold ?? 0.72;
  const sourceChunks = options?.sourceChunks ?? [];
  const existingTexts = (options?.existingQuestions ?? [])
    .map((q) => String(q?.text || "").trim())
    .filter(Boolean);

  const valid: Record<string, any>[] = [];
  const rejected: ValidationRejection[] = [];
  let duplicateCount = 0;
  let ungroundedCount = 0;

  const acceptedTexts: string[] = [...existingTexts];

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    const reasons: string[] = [];

    if (!item || typeof item !== "object") {
      rejected.push({ index: i, reasons: ["Phần tử không phải JSON object hợp lệ."] });
      continue;
    }

    const q = item as Record<string, any>;
    const text = typeof q.text === "string" ? q.text.trim() : "";

    if (q.type !== expectedType) {
      reasons.push(`Sai dạng câu hỏi (nhận "${String(q.type)}", cần "${expectedType}").`);
    }
    if (text.length < 8) {
      reasons.push("Nội dung câu hỏi rỗng hoặc quá ngắn.");
    }

    // Type-specific deterministic checks
    let normalizedOptions: string[] = [];
    let normalizedCorrect: number | undefined;
    let normalizedCorrectAnswers: any[] = [];

    if (expectedType === "MULTIPLE_CHOICE") {
      normalizedOptions = Array.isArray(q.options)
        ? q.options.filter((o: unknown) => typeof o === "string" && o.trim().length > 0).map((o: string) => o.trim())
        : [];
      if (normalizedOptions.length !== 4) {
        reasons.push(`Cần đúng 4 lựa chọn hợp lệ (nhận ${normalizedOptions.length}).`);
      } else {
        const distinctOpts = new Set(normalizedOptions.map(normalizeForComparison));
        if (distinctOpts.size < 4) {
          reasons.push("Có phương án trả lời bị trùng lặp nội dung.");
        }
      }
      const c = Number(q.correct);
      if (q.correct == null || !Number.isInteger(c) || c < 0 || c > 3) {
        reasons.push(`Chỉ số đáp án đúng không hợp lệ (${String(q.correct)}).`);
      } else {
        normalizedCorrect = c;
      }
    } else if (expectedType === "TRUE_FALSE_CLUSTER") {
      normalizedOptions = Array.isArray(q.options)
        ? q.options.filter((o: unknown) => typeof o === "string" && o.trim().length > 0).map((o: string) => o.trim())
        : [];
      if (normalizedOptions.length !== 4) {
        reasons.push(`Cần đúng 4 phát biểu Đúng/Sai (nhận ${normalizedOptions.length}).`);
      } else {
        const distinctOpts = new Set(normalizedOptions.map(normalizeForComparison));
        if (distinctOpts.size < 4) {
          reasons.push("Có phát biểu Đúng/Sai bị trùng lặp nội dung.");
        }
      }
      if (
        !Array.isArray(q.correctAnswers) ||
        q.correctAnswers.length !== 4 ||
        q.correctAnswers.some((a: unknown) => typeof a !== "boolean")
      ) {
        reasons.push("Mảng correctAnswers phải gồm đúng 4 giá trị boolean.");
      } else {
        normalizedCorrectAnswers = q.correctAnswers;
      }
    } else {
      normalizedCorrectAnswers = Array.isArray(q.correctAnswers)
        ? q.correctAnswers
            .filter((a: unknown) => typeof a === "string" && a.trim().length > 0 && a.trim().length <= 300)
            .map((a: string) => a.trim())
        : [];
      if (normalizedCorrectAnswers.length === 0) {
        reasons.push("Câu trả lời ngắn thiếu đáp án hợp lệ.");
      }
    }

    // Teacher support / explanation check
    const teacherSupport = getQuestionTeacherSupport(q);
    if (requireSupport && !hasCompleteTeacherSupport({ teacherSupport })) {
      reasons.push("Thiếu phần giải thích / hỗ trợ giáo viên (hint, solution, teachingNotes).");
    }

    // Grounding verification (when Light RAG source chunks are supplied)
    let verifiedCitation: SourceCitation | undefined;
    if (sourceChunks.length > 0) {
      const citRes = verifyCitationAgainstChunks(q.sourceCitation, sourceChunks);
      if (!citRes.ok) {
        ungroundedCount++;
        reasons.push(citRes.reason || "Trích dẫn nguồn không hợp lệ.");
      } else {
        verifiedCitation = citRes.normalized;
      }
    }

    // Deterministic duplicate check against existing + current batch
    if (text.length >= 8) {
      const isDup = acceptedTexts.some(
        (prev) => computeTokenJaccard(prev, text) >= duplicateThreshold
      );
      if (isDup) {
        duplicateCount++;
        reasons.push("Câu hỏi bị trùng lặp nội dung với câu đã tồn tại.");
      }
    }

    if (reasons.length > 0) {
      rejected.push({ index: i, reasons });
      continue;
    }

    acceptedTexts.push(text);
    const normalizedQuestion: Record<string, any> = {
      ...q,
      type: expectedType,
      text,
      options: expectedType === "SHORT_ANSWER" ? [] : normalizedOptions,
      teacherSupport,
      explanation: String(q.explanation || teacherSupport.solution || "").trim(),
      ...(normalizedCorrect !== undefined ? { correct: normalizedCorrect } : {}),
      correctAnswers: normalizedCorrectAnswers,
      ...(verifiedCitation ? { sourceCitation: verifiedCitation } : {}),
      ...(typeof q.bloomLevel === "string" && q.bloomLevel.trim()
        ? { bloomLevel: q.bloomLevel.trim().toUpperCase() }
        : {}),
    };

    valid.push(normalizedQuestion);
  }

  return {
    valid,
    rejected,
    stats: {
      totalRaw: rawList.length,
      validCount: valid.length,
      rejectedCount: rejected.length,
      duplicateCount,
      ungroundedCount,
    },
  };
}
