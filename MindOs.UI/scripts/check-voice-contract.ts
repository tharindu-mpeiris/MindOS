/**
 * Contract test: the browser accepts every valid command in the shared
 * examples and refuses every invalid one.
 *
 * Runs directly under Node's type stripping (Node 22.18+), which is why
 * `erasableSyntaxOnly` is on and `protocol.ts` imports nothing. The Python
 * half of the same contract is `MindOs.Voice/tests/test_contract.py`.
 *
 *   npm run test:contract
 */
import { readFileSync } from 'node:fs';
import { parseVoiceCommand, VOICE_RPC_METHOD } from '../src/features/voice/lib/protocol.ts';

interface Examples {
  readonly rpcMethod: string;
  readonly valid: { readonly commands: readonly unknown[] };
  readonly invalid: { readonly commands: readonly unknown[] };
}

const examples = JSON.parse(
  readFileSync(new URL('../../contracts/voice-protocol.examples.json', import.meta.url), 'utf8'),
) as Examples;

const failures: string[] = [];

if (examples.rpcMethod !== VOICE_RPC_METHOD) {
  failures.push(
    `RPC method differs: contract "${examples.rpcMethod}", client "${VOICE_RPC_METHOD}".`,
  );
}

for (const command of examples.valid.commands) {
  const parsed = parseVoiceCommand(command);
  if ('error' in parsed)
    failures.push(`Refused a valid command ${JSON.stringify(command)}: ${parsed.error}`);
}

for (const command of examples.invalid.commands) {
  if (!('error' in parseVoiceCommand(command)))
    failures.push(`Accepted an invalid command ${JSON.stringify(command)}.`);
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log(
  `voice contract: ${String(examples.valid.commands.length)} valid and ${String(examples.invalid.commands.length)} invalid commands checked.`,
);
