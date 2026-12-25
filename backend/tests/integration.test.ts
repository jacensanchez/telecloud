import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import request from 'supertest';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const app = createApp();

function extractCookiesAndCsrf(res: request.Response): { cookieHeader: string; csrfToken: string } {
  const rawSetCookies = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookies = (rawSetCookies || []).map((c) => c.split(';')[0]);
  const csrfPair = cookies.find((c) => c.startsWith('telecloud_csrf='));
  const csrfToken = csrfPair ? csrfPair.split('=')[1] : '';
  return { cookieHeader: cookies.join('; '), csrfToken };
}

describe('TeleCloud API Integration Suite', () => {
  let userACookie = '';
  let userACsrf = '';
  let userBCookie = '';
  let userBCsrf = '';
  let folderId = '';
  let uploadedFileId = '';
  let copiedFileId = '';
  let imageFileId = '';
  let albumId = '';
  let testImagePath = '';
  let testTextPath = '';

  beforeAll(async () => {
    // Clean database tables before integration run
    await prisma.albumFile.deleteMany();
    await prisma.album.deleteMany();
    await prisma.shareLink.deleteMany();
    await prisma.fileTag.deleteMany();
    await prisma.tag.deleteMany();
    await prisma.favorite.deleteMany();
    await prisma.uploadTask.deleteMany();
    await prisma.syncJob.deleteMany();
    await prisma.activityLog.deleteMany();
    await prisma.file.deleteMany();
    await prisma.storageObject.deleteMany();
    await prisma.folder.deleteMany();
    await prisma.storageChannel.deleteMany();
    await prisma.telegramAccount.deleteMany();
    await prisma.userSession.deleteMany();
    await prisma.userSetting.deleteMany();
    await prisma.user.deleteMany();

    testImagePath = path.join(os.tmpdir(), `telecloud-test-img-${Date.now()}.png`);
    await sharp({
      create: { width: 320, height: 240, channels: 4, background: { r: 14, g: 165, b: 233, alpha: 1 } },
    })
      .png()
      .toFile(testImagePath);

    testTextPath = path.join(os.tmpdir(), `telecloud-test-doc-${Date.now()}.txt`);
    fs.writeFileSync(testTextPath, 'TeleCloud Documento de Prueba\nLinea 2: Almacenamiento personal.');
  });

  afterAll(async () => {
    if (fs.existsSync(testImagePath)) fs.unlinkSync(testImagePath);
    if (fs.existsSync(testTextPath)) fs.unlinkSync(testTextPath);
    await prisma.$disconnect();
  });

  it('registers users, issues HttpOnly cookies, and enforces CSRF protection', async () => {
    const regA = await request(app).post('/api/auth/register').send({
      email: 'alice@telecloud.local',
      name: 'Alice Admin',
      password: 'PasswordSegura123!',
    });
    expect(regA.status).toBe(201);
    expect(regA.body.user.role).toBe('admin');
    const authA = extractCookiesAndCsrf(regA);
    userACookie = authA.cookieHeader;
    userACsrf = authA.csrfToken;
    expect(userACsrf.length).toBeGreaterThan(10);

    // State-changing request without CSRF header must fail with 403
    const csrfBlocked = await request(app)
      .post('/api/folders')
      .set('Cookie', userACookie)
      .send({ name: 'SinCSRF' });
    expect(csrfBlocked.status).toBe(403);

    const regB = await request(app).post('/api/auth/register').send({
      email: 'bob@telecloud.local',
      name: 'Bob User',
      password: 'PasswordSegura456!',
    });
    expect(regB.status).toBe(201);
    const authB = extractCookiesAndCsrf(regB);
    userBCookie = authB.cookieHeader;
    userBCsrf = authB.csrfToken;
  });

  it('reports truthful Telegram status (simulated mode when credentials are absent)', async () => {
    const res = await request(app).get('/api/telegram/status').set('Cookie', userACookie);
    expect(res.status).toBe(200);
    expect(res.body.connected).toBe(false);
    expect(res.body.isSimulated).toBe(true);
    expect(res.body.securityNotice).toContain('extremo a extremo');
  });

  it('creates virtual folders, breadcrumbs, and prevents cyclic moves', async () => {
    const createRoot = await request(app)
      .post('/api/folders')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ name: 'Proyectos 2026' });
    expect(createRoot.status).toBe(201);
    folderId = createRoot.body.folder.id;

    const createChild = await request(app)
      .post('/api/folders')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ name: 'Documentos', parentId: folderId });
    expect(createChild.status).toBe(201);
    const childId = createChild.body.folder.id;

    const cyclic = await request(app)
      .patch(`/api/folders/${folderId}`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ parentId: childId });
    expect(cyclic.status).toBe(400);

    const listChild = await request(app)
      .get(`/api/folders?parentId=${childId}`)
      .set('Cookie', userACookie);
    expect(listChild.status).toBe(200);
    expect(listChild.body.breadcrumbs).toHaveLength(2);
    expect(listChild.body.breadcrumbs[0].name).toBe('Proyectos 2026');
  });

  it('uploads files, generates thumbnails, deduplicates SHA-256, supports Range requests and logical copies', async () => {
    const upDoc = await request(app)
      .post('/api/files/upload')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .field('folderId', folderId)
      .attach('files', testTextPath);

    expect(upDoc.status).toBe(201);
    uploadedFileId = upDoc.body.uploaded[0].file.id;
    expect(upDoc.body.uploaded[0].file.category).toBe('document');

    // Logical copy should share StorageObject and increment refCount
    const copyRes = await request(app)
      .post(`/api/files/${uploadedFileId}/copy`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ folderId, customName: 'Copia de Prueba.txt' });
    expect(copyRes.status).toBe(201);
    copiedFileId = copyRes.body.file.id;
    expect(copyRes.body.file.storage.refCount).toBe(2);

    // Duplicates endpoint should detect both entries sharing the same SHA-256
    const dupRes = await request(app).get('/api/files/duplicates').set('Cookie', userACookie);
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.duplicateGroups).toHaveLength(1);
    expect(dupRes.body.duplicateGroups[0].count).toBe(2);

    // HTTP Range request (206 Partial Content)
    const rangeRes = await request(app)
      .get(`/api/files/${uploadedFileId}/stream`)
      .set('Cookie', userACookie)
      .set('Range', 'bytes=0-8');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-8\//);
    expect(rangeRes.text).toBe('TeleCloud');

    // Upload real PNG image and verify thumbnail generation
    const upImg = await request(app)
      .post('/api/files/upload')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .attach('files', testImagePath);
    expect(upImg.status).toBe(201);
    imageFileId = upImg.body.uploaded[0].file.id;
    expect(upImg.body.uploaded[0].file.category).toBe('photo');
    expect(upImg.body.uploaded[0].file.hasThumbnail).toBe(true);
    expect(upImg.body.uploaded[0].file.mediaWidth).toBe(320);

    const thumbRes = await request(app)
      .get(`/api/files/${imageFileId}/thumbnail`)
      .set('Cookie', userACookie);
    expect(thumbRes.status).toBe(200);
    expect(thumbRes.headers['content-type']).toBe('image/webp');
  });

  it('enforces strict user data isolation', async () => {
    const bobRead = await request(app).get(`/api/files/${uploadedFileId}`).set('Cookie', userBCookie);
    expect(bobRead.status).toBe(404);

    const bobDelete = await request(app)
      .delete(`/api/files/${uploadedFileId}`)
      .set('Cookie', userBCookie)
      .set('X-CSRF-Token', userBCsrf);
    expect(bobDelete.status).toBe(404);
  });

  it('supports favorites, tags, virtual albums, dashboard stats, sync, and backup export', async () => {
    const fav = await request(app)
      .post(`/api/files/${imageFileId}/favorite`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf);
    expect(fav.status).toBe(200);
    expect(fav.body.isFavorite).toBe(true);

    const tag = await request(app)
      .post(`/api/files/${imageFileId}/tags`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ name: 'Vacaciones' });
    expect(tag.status).toBe(200);
    expect(tag.body.file.tags[0].name).toBe('Vacaciones');

    const albumCreate = await request(app)
      .post('/api/albums')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ name: 'Viaje 2026', description: 'Recuerdos' });
    expect(albumCreate.status).toBe(201);
    albumId = albumCreate.body.album.id;

    const addToAlbum = await request(app)
      .post(`/api/albums/${albumId}/files`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ fileIds: [imageFileId] });
    expect(addToAlbum.status).toBe(200);

    const dash = await request(app).get('/api/dashboard').set('Cookie', userACookie);
    expect(dash.status).toBe(200);
    expect(dash.body.stats.totalFiles).toBe(3);
    expect(dash.body.stats.photos).toBe(1);
    expect(dash.body.stats.documents).toBe(2);

    const syncRes = await request(app)
      .post('/api/sync/run')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf);
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.job.status).toBe('completed');

    const backupRes = await request(app).get('/api/backup/catalog').set('Cookie', userACookie);
    expect(backupRes.status).toBe(200);
    const catalog = JSON.parse(backupRes.text);
    expect(catalog.files).toHaveLength(3);
    expect(catalog.albums).toHaveLength(1);

    // Reclassify file to audio and batch-tag it
    const reclassify = await request(app)
      .patch(`/api/files/${uploadedFileId}`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ category: 'audio' });
    expect(reclassify.status).toBe(200);
    expect(reclassify.body.file.category).toBe('audio');

    const audioList = await request(app)
      .get('/api/files?category=audio')
      .set('Cookie', userACookie);
    expect(audioList.status).toBe(200);
    expect(audioList.body.files).toHaveLength(1);

    const batchTag = await request(app)
      .post('/api/files/batch')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ action: 'add_tag', fileIds: [uploadedFileId], tagName: 'Podcast', tagColor: '#ec4899' });
    expect(batchTag.status).toBe(200);

    // Streaming ZIP download for folder and album
    const folderZip = await request(app)
      .get(`/api/folders/${folderId}/download-zip`)
      .set('Cookie', userACookie);
    expect(folderZip.status).toBe(200);
    expect(folderZip.headers['content-type']).toContain('application/zip');

    const albumZip = await request(app)
      .get(`/api/albums/${albumId}/download-zip`)
      .set('Cookie', userACookie);
    expect(albumZip.status).toBe(200);
    expect(albumZip.headers['content-type']).toContain('application/zip');

    // Client-generated thumbnail upload cache endpoint
    const thumbUploadRes = await request(app)
      .post(`/api/files/${uploadedFileId}/thumbnail`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .attach('thumbnail', testImagePath);
    expect(thumbUploadRes.status).toBe(201);
    expect(thumbUploadRes.body.hasThumbnail).toBe(true);

    // Secure share link with security code & download disabled
    const createShare = await request(app)
      .post('/api/shares')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({
        resourceType: 'file',
        fileId: uploadedFileId,
        securityCode: '482915',
        allowDownload: false,
        expiresInHours: 24,
        maxAccessCount: 5,
      });
    expect(createShare.status).toBe(201);
    const shareToken = createShare.body.share.token as string;
    const shareId = createShare.body.share.id as string;
    expect(createShare.body.share.hasSecurityCode).toBe(true);

    // Guest inspecting share before unlock gets locked=true without file metadata
    const lockedRes = await request(app).get(`/api/public/share/${shareToken}`);
    expect(lockedRes.status).toBe(200);
    expect(lockedRes.body.locked).toBe(true);
    expect(lockedRes.body.file).toBeUndefined();

    // Wrong code must fail with 401
    const wrongCode = await request(app)
      .post(`/api/public/share/${shareToken}/unlock`)
      .send({ code: '000000' });
    expect(wrongCode.status).toBe(401);

    // Correct code unlocks and issues HttpOnly unlock cookie
    const unlockOk = await request(app)
      .post(`/api/public/share/${shareToken}/unlock`)
      .send({ code: '482915' });
    expect(unlockOk.status).toBe(200);
    const guestCookies = ((unlockOk.headers['set-cookie'] as unknown as string[]) || [])
      .map((c) => c.split(';')[0])
      .join('; ');

    // Unlocked guest can view metadata & stream, but download is forbidden (403)
    const unlockedView = await request(app)
      .get(`/api/public/share/${shareToken}`)
      .set('Cookie', guestCookies);
    expect(unlockedView.status).toBe(200);
    expect(unlockedView.body.locked).toBe(false);
    expect(unlockedView.body.file.id).toBe(uploadedFileId);

    const blockedDl = await request(app)
      .get(`/api/public/share/${shareToken}/download`)
      .set('Cookie', guestCookies);
    expect(blockedDl.status).toBe(403);

    // Revoking share link immediately blocks guest with 410
    await request(app)
      .patch(`/api/shares/${shareId}`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({ revoked: true });

    const afterRevoke = await request(app)
      .get(`/api/public/share/${shareToken}`)
      .set('Cookie', guestCookies);
    expect(afterRevoke.status).toBe(410);

    // Folder share link without security code allows ZIP download
    const folderShare = await request(app)
      .post('/api/shares')
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf)
      .send({
        resourceType: 'folder',
        folderId,
        allowDownload: true,
      });
    expect(folderShare.status).toBe(201);
    const folderShareToken = folderShare.body.share.token as string;

    const publicFolderRes = await request(app).get(`/api/public/share/${folderShareToken}`);
    expect(publicFolderRes.status).toBe(200);
    expect(publicFolderRes.body.resourceType).toBe('folder');
    expect(publicFolderRes.body.files.length).toBeGreaterThanOrEqual(1);

    const publicZipRes = await request(app).get(`/api/public/share/${folderShareToken}/download-zip`);
    expect(publicZipRes.status).toBe(200);
    expect(publicZipRes.headers['content-type']).toContain('application/zip');
  });

  it('preserves remote object when permanently deleting 1 of 2 logical copies', async () => {
    // Require confirmation
    const unconfirmed = await request(app)
      .delete(`/api/files/${copiedFileId}/permanent`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf);
    expect(unconfirmed.status).toBe(400);

    const deletedCopy = await request(app)
      .delete(`/api/files/${copiedFileId}/permanent?confirm=true`)
      .set('Cookie', userACookie)
      .set('X-CSRF-Token', userACsrf);
    expect(deletedCopy.status).toBe(200);

    // Original file must still download cleanly because StorageObject still has refCount = 1
    const dl = await request(app)
      .get(`/api/files/${uploadedFileId}/download`)
      .set('Cookie', userACookie);
    expect(dl.status).toBe(200);
    expect(dl.text).toContain('TeleCloud Documento de Prueba');
  });
});
