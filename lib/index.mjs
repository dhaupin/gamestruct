/**
 * gamestruct — the bridgeworks.
 *
 * The shared contract between a game world (a "door") and an agent brain (a
 * "client"), built so the SAME surface serves a human with assistive
 * technology and a machine agent. Four primitives, two lanes, one tree.
 *
 *   import { Bridge, ROLES, ACTIONS, human, agent } from 'gamestruct'
 *
 *   const bridge = new Bridge({ name: 'pause menu' })
 *   bridge.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start' })
 *   bridge.on('ui:start', { activate: () => startGame() })
 *
 *   human.a11yDump(bridge)        // what a screen reader reads
 *   agent.toolCatalog(bridge)     // what an MCP client auto-wires
 *   await bridge.act('ui:start')  // either lane can drive it
 *
 * See SPEC.md for the normative contract.
 */

export { ROLES, ACTIONS, INTERACTIVE_ROLES, CONTROL_ROLES, LIVE_ROLES, LIVE_POLITENESS, isInteractiveRole, isControlRole, isLiveRole, defaultAction } from './roles.mjs';
export { Tree, mintHandle } from './tree.mjs';
export { EventRing } from './events.mjs';
export { Bridge, DATA_URL_MAX, matchesSnapshot } from './bridge.mjs';
export { CORE_PREDICATES, evaluatePredicate, predicateKeys } from './predicates.mjs';
export { AWAITING_APPROVAL, awaitingApproval, isAwaitingApproval } from './approval.mjs';
export { bundleEmbedded, DEFAULT_ENTRY, DEFAULT_GLOBAL } from './bundle.mjs';

import * as human from './profiles/human.mjs';
import * as agent from './profiles/agent.mjs';
import * as httpBinding from './bindings/http.mjs';
import * as mcpBinding from './bindings/mcp.mjs';
import * as embeddedBinding from './bindings/embedded.mjs';

export const profiles = Object.freeze({ human, agent });
export const bindings = Object.freeze({ http: httpBinding, mcp: mcpBinding, embedded: embeddedBinding });
export { human, agent, httpBinding, mcpBinding, embeddedBinding };

export { VERSION } from './version.mjs';
export { runAudit, EXIT_CLEAN, EXIT_FAIL, EXIT_UNREACHABLE } from './audit-runner.mjs';
