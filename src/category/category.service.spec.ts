import { ConflictException, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { CategoryService } from './category.service';
import { CategoryRepository } from './category.repository';

const USER = 'user-1';

describe('CategoryService (user categories)', () => {
  let repo: jest.Mocked<CategoryRepository>;
  let service: CategoryService;

  beforeEach(() => {
    repo = {
      create: jest.fn(async (c) => ({ id: 'new', ...c })),
      findAll: jest.fn(),
      findByTitle: jest.fn(),
      findOne: jest.fn(),
      findAllForUser: jest.fn(),
      findAvailableForUser: jest.fn(),
      findOneForUser: jest.fn(),
      findUsableByUser: jest.fn(),
      findTitleConflict: jest.fn().mockResolvedValue(null),
      update: jest.fn(async (id, c) => ({ id, ...c })),
      remove: jest.fn().mockResolvedValue({ affected: 1 }),
    } as unknown as jest.Mocked<CategoryRepository>;
    service = new CategoryService(repo);
  });

  it('creates a category owned by the caller', async () => {
    const created = await service.createForUser(USER, { title: 'Gym' });

    expect(repo.findTitleConflict).toHaveBeenCalledWith(USER, 'Gym', undefined);
    expect(repo.create).toHaveBeenCalledWith({ title: 'Gym', userId: USER });
    expect(created).toMatchObject({ title: 'Gym', userId: USER });
  });

  it('rejects a title that is already a default category', async () => {
    repo.findTitleConflict.mockResolvedValue({ id: 'd', title: 'Food', userId: null } as any);

    await expect(service.createForUser(USER, { title: 'food' })).rejects.toThrow('already a default category');
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("rejects a title the caller already uses", async () => {
    repo.findTitleConflict.mockResolvedValue({ id: 'c', title: 'Gym', userId: USER } as any);

    await expect(service.createForUser(USER, { title: 'Gym' })).rejects.toThrow(ConflictException);
  });

  it('marks defaults in the available list', async () => {
    repo.findAvailableForUser.mockResolvedValue([
      { id: 'd', title: 'Food', userId: null },
      { id: 'c', title: 'Gym', userId: USER },
    ] as any);

    const list = await service.findAvailableForUser(USER);

    expect(list.map((c) => c.isDefault)).toEqual([true, false]);
  });

  it("404s on a category the caller doesn't own", async () => {
    repo.findOneForUser.mockResolvedValue(null);

    await expect(service.findOneForUser(USER, 'other')).rejects.toThrow(NotFoundException);
    await expect(service.updateForUser(USER, 'other', { title: 'x' })).rejects.toThrow(NotFoundException);
    await expect(service.removeForUser(USER, 'other')).rejects.toThrow(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
  });

  it('renames an owned category, ignoring its own title in the conflict check', async () => {
    repo.findOneForUser.mockResolvedValue({ id: 'c', title: 'Gym', userId: USER } as any);

    await service.updateForUser(USER, 'c', { title: 'GYM' });

    expect(repo.findTitleConflict).toHaveBeenCalledWith(USER, 'GYM', 'c');
    expect(repo.update).toHaveBeenCalledWith('c', { title: 'GYM' });
  });

  it('returns 409 when deleting a category that transactions use', async () => {
    repo.findOneForUser.mockResolvedValue({ id: 'c', title: 'Gym', userId: USER } as any);
    repo.remove.mockRejectedValue(new QueryFailedError('DELETE', [], Object.assign(new Error('fk'), { code: '23503' })));

    await expect(service.removeForUser(USER, 'c')).rejects.toThrow(ConflictException);
  });

  it('deletes an unused owned category', async () => {
    repo.findOneForUser.mockResolvedValue({ id: 'c', title: 'Gym', userId: USER } as any);

    await expect(service.removeForUser(USER, 'c')).resolves.toEqual({ deleted: true });
    expect(repo.remove).toHaveBeenCalledWith('c');
  });

  it('only allows defaults or own categories on transactions', async () => {
    repo.findUsableByUser.mockResolvedValue(null);
    await expect(service.assertUsableByUser(USER, 'someone-elses')).rejects.toThrow(NotFoundException);

    repo.findUsableByUser.mockResolvedValue({ id: 'c', userId: USER } as any);
    await expect(service.assertUsableByUser(USER, 'c')).resolves.toMatchObject({ id: 'c' });
  });
});
