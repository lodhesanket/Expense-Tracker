// src/auth/budgetLock.ts
import { Capacitor, registerPlugin } from '@capacitor/core';
import { hashPassword } from './authService';

const BUDGET_PIN_KEY = 'expense_tracker_budget_pin_v1';

interface StoredBudgetPin {
  salt: string;
  hash: string;
  updatedAt: string;
}

interface BudgetLockPluginInterface {
  isAvailable(): Promise<{ available: boolean }>;
  authenticate(options?: { title?: string; subtitle?: string }): Promise<void>;
}

const BudgetLockNative = registerPlugin<BudgetLockPluginInterface>('BudgetLock');

// Generate random hex salt using Web Crypto
function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Constant-time string comparison for PIN hash verification
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function readStoredPin(): StoredBudgetPin | null {
  try {
    const raw = globalThis.localStorage.getItem(BUDGET_PIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredBudgetPin>;
    if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return parsed as StoredBudgetPin;
    }
    return null;
  } catch {
    return null;
  }
}

// Check whether a 4-digit Budget PIN has been configured on this device
export function hasBudgetPin(): boolean {
  return readStoredPin() !== null;
}

// Save or replace the 4-digit Budget PIN as a salted SHA-256 digest
export async function setBudgetPin(pin: string): Promise<void> {
  if (!/^\d{4}$/.test(pin)) {
    throw new Error('Enter a 4-digit numeric PIN');
  }
  const salt = randomHex(16);
  const hash = await hashPassword(salt, `budget-pin:${pin}`);
  const record: StoredBudgetPin = {
    salt,
    hash,
    updatedAt: new Date().toISOString(),
  };
  globalThis.localStorage.setItem(BUDGET_PIN_KEY, JSON.stringify(record));
}

// Verify a candidate 4-digit PIN against the stored digest
export async function verifyBudgetPin(pin: string): Promise<boolean> {
  if (!/^\d{4}$/.test(pin)) {
    return false;
  }
  const stored = readStoredPin();
  if (!stored) return false;
  const candidate = await hashPassword(stored.salt, `budget-pin:${pin}`);
  return timingSafeEqual(candidate, stored.hash);
}

// Change an existing 4-digit Budget PIN after verifying the current PIN
export async function updateBudgetPin(
  currentPin: string,
  newPin: string
): Promise<void> {
  const valid = await verifyBudgetPin(currentPin);
  if (!valid) {
    throw new Error('Current Budget PIN is incorrect');
  }
  await setBudgetPin(newPin);
}

// Check whether Android native biometric / device-lock approval is available
export async function isBiometricAvailable(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    return false;
  }
  try {
    const res = await BudgetLockNative.isAvailable();
    return Boolean(res?.available);
  } catch {
    return false;
  }
}

// Trigger the native Android BiometricPrompt (fingerprint, face, or device lock)
export async function authenticateWithBiometric(): Promise<void> {
  await BudgetLockNative.authenticate({
    title: 'Unlock Monthly Budgets',
    subtitle: 'Approve with fingerprint, face, or device PIN',
  });
}
