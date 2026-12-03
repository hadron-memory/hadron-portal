/**
 * portal#2695: the vocabulary of definition nodes, named once. A definition node is an instruction for an LLM, as
 * opposed to knowledge: node type `system` is the instruction class, and a role names the kind. Every portal read,
 * write and predicate on these takes its value from here, so a renamed role is one edit and not a silent mismatch
 * between a page and the tests that claim to exercise it.
 *
 * Source of the values: hadron-server `src/lib/bootPrompt.ts` at a77531eb (the boot-prompt family) and the
 * #5453 migration (the chatbot roles); hrn:node:hadronmemory.com:specs:cor:dmo:020:04 for the class. The chatbot
 * role names are Proposed in hrn:node:hadronmemory.com:hadron-dev-team-shared:decisions:2026-11-27-holger-rulings-to-bo-system-nodes-and-roles;
 * if Holger changes one it changes here.
 */

/** The instruction class: instructions for an LLM. The one predicate for "is an instruction" is {@link isInstructionNode}. */
export const INSTRUCTION_NODE_TYPE = 'system';

/** The retired node type of a compiled boot prompt, still accepted until no row carries it (portal#1903). */
export const LEGACY_COMPILED_BOOT_PROMPT_TYPE = 'compiled-boot-prompt';

export const ROLE_BOOT_PROMPT_COMPILED = 'prompt.boot.compiled';
export const ROLE_BOOT_PROMPT_SOURCE = 'prompt.boot.source';
export const ROLE_BOOT_PROMPT_RULE = 'prompt.boot.rule';

export const ROLE_CHATBOT_CONVERSATION = 'chatbot.conversation';
export const ROLE_CHATBOT_STAGE = 'chatbot.stage';
export const ROLE_CHATBOT_PROMPT = 'chatbot.prompt';

/**
 * A node's class: `instruction` when its type is `system`, `knowledge` for every other type. Tasks and processes join
 * the instruction class when the server moves them to `system` (hadron-server#5485); nothing here names them, so
 * they appear under Instructions with no portal edit.
 */
export type NodeClass = 'instruction' | 'knowledge';

export function isInstructionNode(node: { nodeType?: string | null }): boolean {
  return node.nodeType === INSTRUCTION_NODE_TYPE;
}

export function nodeClassOf(node: { nodeType?: string | null }): NodeClass {
  return isInstructionNode(node) ? 'instruction' : 'knowledge';
}

/**
 * A compiled boot prompt: the role says so, and a node still typed `compiled-boot-prompt` (before the server slice
 * deployed everywhere) is one too. The legacy ROLE `boot-prompt.compiled` is deliberately not: the server reads it as a
 * source on any other type, so honouring it here would lock a source's editor.
 */
export function isCompiledBootPrompt(node: { nodeType?: string | null; role?: string | null }): boolean {
  return node.role === ROLE_BOOT_PROMPT_COMPILED || node.nodeType === LEGACY_COMPILED_BOOT_PROMPT_TYPE;
}
