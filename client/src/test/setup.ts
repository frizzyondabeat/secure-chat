import { Buffer } from 'buffer';

if (!globalThis.btoa) {
  globalThis.btoa = (data: string) => Buffer.from(data, 'binary').toString('base64');
}

if (!globalThis.atob) {
  globalThis.atob = (data: string) => Buffer.from(data, 'base64').toString('binary');
}

