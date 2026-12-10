// Runs before every test file. No AI keys exist in test environments, so the
// NPC's Azure OpenAI calls are replaced with simple fakes. Tests can change
// their behaviour with vi.mocked(...).mockImplementation(...).
import { vi } from 'vitest';

process.env.MY_ENCRYPTION = 'test-encryption-key';

vi.mock('../service/AI/LLMCalls.js', () => ({
  // Default NPC behaviour: always take the first card in the pack.
  pickCardWithLLM: vi.fn(async (pickData) => ({
    card: pickData.cards_to_pick_from[0].id,
    reasoning: 'test pick',
  })),
  analyzePoolWithLLM: vi.fn(async () => ({ summary: 'test summary' })),
}));

vi.mock('../service/AI/Caller.js', () => ({
  callLLM: vi.fn(async () => ({})),
  createWriteUp: vi.fn(async () => {}),
}));

// NPCs write their pools to ./drafts at the end of a draft. Keep tests from
// touching the disk.
vi.mock('../service/NPCResults.js', () => ({
  saveDraftPool: vi.fn(),
}));
