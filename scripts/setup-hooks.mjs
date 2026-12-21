// Points git at the repo's hooks (.githooks) so the secret check runs before every commit.
// Runs on `npm install`; does nothing when this is not a git checkout.
import { execSync } from 'node:child_process';
try {
  execSync('git config core.hooksPath .githooks', { stdio: 'ignore' });
} catch {
  // Not a git checkout (for example an extracted archive): nothing to set up.
}
