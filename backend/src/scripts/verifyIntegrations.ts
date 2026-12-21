import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { disconnectDatabase, pingDatabase } from '../config/db.js';
import { env, getIntegrationCapabilities } from '../config/env.js';
import { OpenAiLlmProvider } from '../providers/llm/LlmProvider.js';
import { NodemailerMailProvider } from '../providers/mail/MailProvider.js';
import { createStorageProvider } from '../providers/storage/StorageProvider.js';
import { sha256Hex } from '../utils/crypto.js';

interface IntegrationCheckRow {
  service: string;
  implemented: boolean;
  configured: boolean;
  connected: boolean;
  liveTested: boolean;
  detail: string;
}

const STAGING_DB_NAME = env.MONGODB_VERIFY_DB || 'lifto_staging_verify';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

async function main() {
  const caps = getIntegrationCapabilities(env);
  const results: IntegrationCheckRow[] = [];
  const authorizedEmailTo = getArg('--send-to');

  // 1. MongoDB Atlas (strictly uses isolated staging DB name so live user data is never touched)
  if (!caps.mongodbConfigured) {
    results.push({
      service: 'MongoDB Atlas',
      implemented: true,
      configured: false,
      connected: false,
      liveTested: false,
      detail: 'Blocked: Set valid MONGODB_URI in backend/.env',
    });
  } else {
    try {
      await mongoose.connect(env.MONGODB_URI, {
        dbName: STAGING_DB_NAME,
        serverSelectionTimeoutMS: 8000,
      });
      const pingOk = await pingDatabase();
      const diagCol = mongoose.connection.db!.collection('_lifto_healthcheck');
      const id = crypto.randomUUID();
      await diagCol.insertOne({
        _id: id as unknown as mongoose.Types.ObjectId,
        checkedAt: new Date(),
        temporary: true,
      });
      const found = await diagCol.findOne({ _id: id as unknown as mongoose.Types.ObjectId });
      await diagCol.deleteOne({ _id: id as unknown as mongoose.Types.ObjectId });
      results.push({
        service: 'MongoDB Atlas',
        implemented: true,
        configured: true,
        connected: pingOk,
        liveTested: Boolean(pingOk && found),
        detail:
          pingOk && found
            ? `Connected & write/read/delete passed inside isolated DB "${STAGING_DB_NAME}"`
            : 'Ping failed',
      });
    } catch (err) {
      results.push({
        service: 'MongoDB Atlas',
        implemented: true,
        configured: true,
        connected: false,
        liveTested: false,
        detail: err instanceof Error ? err.message : 'Connection failed',
      });
    } finally {
      await disconnectDatabase();
    }
  }

  // 2. Cloudflare R2 (Explicitly skipped under strict ₹0 policy)
  results.push({
    service: 'Cloudflare R2',
    implemented: true,
    configured: false,
    connected: false,
    liveTested: false,
    detail: 'Skipped — Payment Authorization Required (₹0 infrastructure policy)',
  });

  // 2b. Filebase Free S3 (isolated _lifto_verify/ prefix only; falls back cleanly to LocalDiskStorageProvider)
  if (!caps.filebaseConfigured) {
    results.push({
      service: 'Filebase Free (S3)',
      implemented: true,
      configured: false,
      connected: false,
      liveTested: false,
      detail: 'Awaiting optional free credentials (LocalDiskStorageProvider default active at ₹0)',
    });
  } else {
    const storage = createStorageProvider();
    const probeKey = `_lifto_verify/${crypto.randomUUID()}.txt`;
    const probeBuf = Buffer.from('lifto-filebase-isolated-probe');
    const expectedSha = sha256Hex(probeBuf);
    try {
      await storage.putObject({ key: probeKey, body: probeBuf, contentType: 'text/plain' });
      const head = await storage.headObject(probeKey);
      const signed = await storage.getDownloadUrl({
        workspaceId: '_lifto_verify',
        documentId: 'probe',
        variant: 'original',
        key: probeKey,
        contentType: 'text/plain',
        filename: 'probe.txt',
        disposition: 'inline',
        expiresSeconds: 60,
        sizeBytes: probeBuf.length,
      });
      const fetched = await fetch(signed.url);
      const fetchedBuf = Buffer.from(await fetched.arrayBuffer());
      const fetchedSha = sha256Hex(fetchedBuf);
      await storage.deleteObjects([probeKey], { releasedBytes: probeBuf.length });
      const ok = head.exists && fetched.ok && fetchedSha === expectedSha;
      results.push({
        service: 'Filebase Free (S3)',
        implemented: true,
        configured: true,
        connected: ok,
        liveTested: ok,
        detail: ok
          ? `PutObject, HeadObject, Presigned GET, SHA-256 verify, DeleteObjects passed on isolated key ${probeKey}`
          : `HTTP ${fetched.status}`,
      });
    } catch (err) {
      await storage.deleteObjects([probeKey]).catch(() => undefined);
      results.push({
        service: 'Filebase Free (S3)',
        implemented: true,
        configured: true,
        connected: false,
        liveTested: false,
        detail: err instanceof Error ? err.message : 'Filebase check failed',
      });
    }
  }

  // 3. OpenAI GPT API (strict minimal token cap: maxTokens: 24)
  if (!caps.openaiConfigured) {
    results.push({
      service: 'OpenAI GPT API',
      implemented: true,
      configured: false,
      connected: false,
      liveTested: false,
      detail: 'Blocked: Set OPENAI_API_KEY in backend/.env',
    });
  } else {
    try {
      const llm = new OpenAiLlmProvider();
      const reply = await llm.completeGroundedJson({
        systemPrompt: 'Respond ONLY with valid JSON: { "answer": "ok", "citationClientIds": [] }',
        userPrompt: 'Ping',
        temperature: 0,
        maxTokens: 24,
      });
      results.push({
        service: 'OpenAI GPT API',
        implemented: true,
        configured: true,
        connected: true,
        liveTested: Boolean(reply.answer),
        detail: `Model ${reply.model} responded (${reply.inputTokens + reply.outputTokens} tokens)`,
      });
    } catch (err) {
      results.push({
        service: 'OpenAI GPT API',
        implemented: true,
        configured: true,
        connected: false,
        liveTested: false,
        detail: err instanceof Error ? err.message : 'OpenAI request failed',
      });
    }
  }

  // 4. Email (Nodemailer: TLS verify by default; sends only when --send-to <authorized-email> is explicitly given)
  const mail = new NodemailerMailProvider();
  if (!mail.isConfigured()) {
    results.push({
      service: 'Email (Resend / SMTP)',
      implemented: true,
      configured: false,
      connected: false,
      liveTested: false,
      detail: 'Blocked: Set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS in backend/.env',
    });
  } else {
    const check = await mail.verifyTransport();
    let sendDetail = check.ok ? `Nodemailer ${check.provider} TLS auth verified` : check.error ?? 'Failed';
    let liveTested = check.ok;
    if (check.ok && authorizedEmailTo) {
      const sent = await mail.send({
        to: authorizedEmailTo,
        subject: 'LIFTO Staging Mail Verification',
        text: 'LIFTO integration verification email delivered successfully.',
        html: '<p><strong>LIFTO</strong> integration verification email delivered successfully.</p>',
      });
      liveTested = sent.delivered;
      sendDetail = sent.delivered
        ? `Sent to ${authorizedEmailTo} (${sent.messageId ?? sent.provider})`
        : sent.error ?? 'Send failed';
    }
    results.push({
      service: 'Email (Resend / SMTP)',
      implemented: true,
      configured: true,
      connected: check.ok,
      liveTested,
      detail: sendDetail,
    });
  }

  // 5. Azure Document Intelligence
  results.push({
    service: 'Azure Document Intelligence',
    implemented: true,
    configured: caps.azureOcrConfigured,
    connected: caps.azureOcrConfigured,
    liveTested: false,
    detail: caps.azureOcrConfigured
      ? 'Configured; verify end-to-end via POST /workspaces/:wid/invoices/extract'
      : 'Optional (Local pdfjs/Tesseract fallback active); set AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT & KEY',
  });

  // 6. Web Push (VAPID)
  results.push({
    service: 'Web Push (VAPID)',
    implemented: true,
    configured: caps.webPushConfigured,
    connected: caps.webPushConfigured,
    liveTested: false,
    detail: caps.webPushConfigured
      ? 'VAPID keys configured; test via browser push subscription'
      : 'Optional: set VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY to enable browser push notifications',
  });

  console.table(results);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
