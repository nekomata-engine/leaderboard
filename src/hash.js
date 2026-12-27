/** Hashes stand for what must not be kept as it is: a player's id, and an internet address. */

/** @returns {Promise<string>} in hexadecimal digits */
export async function hash(text) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** @param {ArrayBuffer} bytes */
function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Hashes with a random key that never leaves this storage. Without the key,
 * nobody can check a guess against a hash, or work one out.
 */
export class KeyedHash {
  /** @param {SqlStorage} sql */
  constructor(sql) {
    this.sql = sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS reference_key (id INTEGER PRIMARY KEY, key BLOB NOT NULL);
      INSERT INTO reference_key SELECT 1, randomblob(32) WHERE NOT EXISTS (SELECT 1 FROM reference_key);
    `);
  }

  /** @returns {Promise<string>} in hexadecimal digits */
  async of(text) {
    this.key ??= crypto.subtle.importKey(
      "raw", this.sql.exec("SELECT key FROM reference_key").one().key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    );
    return hex(await crypto.subtle.sign("HMAC", await this.key, new TextEncoder().encode(text)));
  }
}
