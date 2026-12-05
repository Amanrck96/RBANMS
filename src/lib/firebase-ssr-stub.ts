/**
 * Lightweight no-op stub for client-only `firebase/*` SDK modules when Next.js
 * pre-renders or SSRs `"use client"` components on the server (`workerd`).
 * Client browser bundles resolve the real `firebase/*` ESM entrypoints via `next.config.ts`.
 */

const noop = () => {};
const asyncEmpty = async () => ({
  exists: () => false,
  data: () => undefined,
  empty: true,
  docs: [],
});

export function initializeApp() {
  return null;
}
export function getApps() {
  return [];
}
export function getApp() {
  return null;
}

export function getAuth() {
  return null;
}
export function onAuthStateChanged() {
  return noop;
}
export async function signInWithEmailAndPassword() {
  return null;
}
export async function signOut() {}
export async function updatePassword() {}
export async function sendPasswordResetEmail() {}

export function getFirestore() {
  return null;
}
export function initializeFirestore() {
  return null;
}
export function collection() {
  return {};
}
export function doc() {
  return {};
}
export function query() {
  return {};
}
export function where() {
  return {};
}
export function orderBy() {
  return {};
}
export function limit() {
  return {};
}
export const getDoc = asyncEmpty;
export const getDocs = asyncEmpty;
export async function setDoc() {}
export async function addDoc() {
  return {};
}
export async function updateDoc() {}
export async function deleteDoc() {}
export function onSnapshot() {
  return noop;
}
export function serverTimestamp() {
  return null;
}
export const Timestamp = {
  now: () => new Date(),
  fromDate: (d: Date) => d,
};

export function getStorage() {
  return null;
}
export function ref() {
  return {};
}
export function uploadBytesResumable() {
  return { on: noop };
}
export async function getDownloadURL() {
  return '';
}
export async function deleteObject() {}
