import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { In, Repository } from 'typeorm';
import {
  CreateWasteCategoryInput,
  UpdateWasteCategoryInput,
} from './dto/waste-category.inputs.js';
import { WasteCategory } from './entities/waste-category.entity.js';

/** 👤 Dueño: Joshua (misma lógica que en el repo REST) */
@Injectable()
export class WasteCategoriesService {
  constructor(
    @InjectRepository(WasteCategory)
    private readonly categoryRepository: Repository<WasteCategory>,
  ) {}

  /** Público. Solo activas, ordenadas por nombre. */
  findAll(): Promise<WasteCategory[]> {
    return this.categoryRepository.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });
  }

  /** Busca por slug ('pilas') o por uuid. 404 si no existe. */
  async findOne(term: string): Promise<WasteCategory> {
    const category = await this.categoryRepository.findOneBy(
      isUUID(term) ? { id: term } : { slug: term.toLowerCase() },
    );
    if (!category) {
      throw new NotFoundException(`La categoría "${term}" no existe`);
    }
    return category;
  }

  /** Lo usan pickups y drop-offs para validar ids. 400 si alguno no existe. */
  async findByIds(ids: string[]): Promise<WasteCategory[]> {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return [];
    const categories = await this.categoryRepository.findBy({
      id: In(uniqueIds),
      isActive: true,
    });
    if (categories.length !== uniqueIds.length) {
      const found = new Set(categories.map((c) => c.id));
      const missing = uniqueIds.filter((id) => !found.has(id));
      throw new BadRequestException(
        `Categorías inexistentes o inactivas: ${missing.join(', ')}`,
      );
    }
    return categories;
  }

  async create(input: CreateWasteCategoryInput): Promise<WasteCategory> {
    await this.assertSlugFree(input.slug);
    return this.categoryRepository.save(this.categoryRepository.create(input));
  }

  async update(
    id: string,
    input: UpdateWasteCategoryInput,
  ): Promise<WasteCategory> {
    const category = await this.findOne(id);
    if (input.slug && input.slug !== category.slug) {
      await this.assertSlugFree(input.slug);
    }
    Object.assign(category, input);
    return this.categoryRepository.save(category);
  }

  /** Soft delete: isActive = false (hay pickups que la referencian). */
  async remove(id: string): Promise<WasteCategory> {
    const category = await this.findOne(id);
    category.isActive = false;
    return this.categoryRepository.save(category);
  }

  private async assertSlugFree(slug: string) {
    if (await this.categoryRepository.existsBy({ slug })) {
      throw new ConflictException(`Ya existe una categoría con slug "${slug}"`);
    }
  }
}
