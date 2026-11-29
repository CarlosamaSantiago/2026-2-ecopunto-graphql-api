import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WasteCategory } from './entities/waste-category.entity.js';
import { WasteCategoriesService } from './waste-categories.service.js';

describe('WasteCategoriesService', () => {
  let service: WasteCategoriesService;

  const uuid = '11111111-1111-4111-8111-111111111111';
  const pilas = {
    id: uuid,
    slug: 'pilas',
    name: 'Pilas',
    isActive: true,
  } as WasteCategory;

  const repo = {
    find: vi.fn(),
    findOneBy: vi.fn(),
    findBy: vi.fn(),
    existsBy: vi.fn(),
    create: vi.fn((data: object) => data),
    save: vi.fn((data: object) => Promise.resolve({ id: 'new', ...data })),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        WasteCategoriesService,
        { provide: getRepositoryToken(WasteCategory), useValue: repo },
      ],
    }).compile();
    service = moduleRef.get(WasteCategoriesService);
  });

  it('findAll trae solo activas ordenadas por nombre', async () => {
    repo.find.mockResolvedValue([pilas]);
    await expect(service.findAll()).resolves.toEqual([pilas]);
    expect(repo.find).toHaveBeenCalledWith({
      where: { isActive: true },
      order: { name: 'ASC' },
    });
  });

  describe('findOne', () => {
    it('busca por uuid', async () => {
      repo.findOneBy.mockResolvedValue(pilas);
      await service.findOne(uuid);
      expect(repo.findOneBy).toHaveBeenCalledWith({ id: uuid });
    });

    it('busca por slug (sin importar mayúsculas)', async () => {
      repo.findOneBy.mockResolvedValue(pilas);
      await service.findOne('PILAS');
      expect(repo.findOneBy).toHaveBeenCalledWith({ slug: 'pilas' });
    });

    it('404 si no existe', async () => {
      repo.findOneBy.mockResolvedValue(null);
      await expect(service.findOne('nada')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('findByIds', () => {
    it('devuelve las categorías sin repetir ids', async () => {
      repo.findBy.mockResolvedValue([pilas]);
      await expect(service.findByIds([uuid, uuid])).resolves.toEqual([pilas]);
    });

    it('lista vacía no consulta la BD', async () => {
      await expect(service.findByIds([])).resolves.toEqual([]);
      expect(repo.findBy).not.toHaveBeenCalled();
    });

    it('400 si falta alguna, nombrando el id', async () => {
      repo.findBy.mockResolvedValue([pilas]);
      await expect(service.findByIds([uuid, 'otro'])).rejects.toThrow(/otro/);
      await expect(service.findByIds([uuid, 'otro'])).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('create', () => {
    const dto = {
      slug: 'vidrio',
      name: 'Vidrio',
      description: 'Botellas',
      deliveryInstructions: 'Limpias',
      icon: 'wine',
    };

    it('crea si el slug está libre', async () => {
      repo.existsBy.mockResolvedValue(false);
      await expect(service.create(dto)).resolves.toMatchObject(dto);
    });

    it('409 si el slug ya existe', async () => {
      repo.existsBy.mockResolvedValue(true);
      await expect(service.create(dto)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('update', () => {
    it('cambia campos y valida el slug nuevo', async () => {
      repo.findOneBy.mockResolvedValue({ ...pilas });
      repo.existsBy.mockResolvedValue(false);
      const res = await service.update(uuid, { slug: 'baterias', name: 'B' });
      expect(res).toMatchObject({ slug: 'baterias', name: 'B' });
      expect(repo.existsBy).toHaveBeenCalledWith({ slug: 'baterias' });
    });

    it('no revisa el slug si no cambia', async () => {
      repo.findOneBy.mockResolvedValue({ ...pilas });
      await service.update(uuid, { slug: 'pilas', pointsReward: 70 });
      expect(repo.existsBy).not.toHaveBeenCalled();
    });

    it('409 si el slug nuevo ya lo usa otra', async () => {
      repo.findOneBy.mockResolvedValue({ ...pilas });
      repo.existsBy.mockResolvedValue(true);
      await expect(
        service.update(uuid, { slug: 'aceite' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  it('remove hace soft delete y devuelve la categoría', async () => {
    repo.findOneBy.mockResolvedValue({ ...pilas });
    await expect(service.remove(uuid)).resolves.toMatchObject({
      isActive: false,
    });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: false }),
    );
  });
});
