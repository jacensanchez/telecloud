import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { requireAuth, requireCsrf } from '../middleware/auth';
import { AppError } from '../utils/errors';

const router = Router();
router.use(requireAuth, requireCsrf);

const createTagSchema = z.object({
  name: z.string().trim().min(1).max(64),
  color: z.string().trim().max(32).optional(),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tags = await prisma.tag.findMany({
      where: { userId: req.user!.userId },
      include: { _count: { select: { fileTags: true } } },
      orderBy: { name: 'asc' },
    });

    res.json({
      tags: tags.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        fileCount: t._count.fileTags,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createTagSchema.parse(req.body);
    const tag = await prisma.tag.upsert({
      where: { userId_name: { userId: req.user!.userId, name: data.name } },
      update: { ...(data.color ? { color: data.color } : {}) },
      create: { userId: req.user!.userId, name: data.name, color: data.color || '#0284c7' },
    });
    res.status(201).json({ tag });
  } catch (err) {
    next(err);
  }
});

const updateTagSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  color: z.string().trim().max(32).optional(),
});

router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = updateTagSchema.parse(req.body);
    const existing = await prisma.tag.findFirst({ where: { id: req.params.id, userId: req.user!.userId } });
    if (!existing) throw new AppError('Etiqueta no encontrada.', 404, 'TAG_NOT_FOUND');

    const tag = await prisma.tag.update({
      where: { id: existing.id },
      data,
    });
    res.json({ tag });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tag = await prisma.tag.findFirst({ where: { id: req.params.id, userId: req.user!.userId } });
    if (!tag) throw new AppError('Etiqueta no encontrada.', 404, 'TAG_NOT_FOUND');

    await prisma.tag.delete({ where: { id: tag.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
