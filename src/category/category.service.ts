import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/create-category.dto';
import { CategoryRepository } from './category.repository';

// Postgres foreign_key_violation: transactions.categoryId is ON DELETE RESTRICT.
const FOREIGN_KEY_VIOLATION = '23503';

@Injectable()
export class CategoryService {

  constructor(private readonly categoryRepository:CategoryRepository){}

  // ---- App default categories (userId NULL) ----

  async create(createCategoryDto: CreateCategoryDto) {
    return this.categoryRepository.create({ ...createCategoryDto, userId: null })
  }

  async findAll() {
    return this.categoryRepository.findAll()
  }

  /** Default category by title, case-insensitive; null when there is none. */
  async findByTitle(title: string) {
    return this.categoryRepository.findByTitle(title)
  }

  async findOne(id: string) {
    const category = await  this.categoryRepository.findOne(id)

    if(!category){
      throw new NotFoundException('Category not found')
    }

    return category
  }

  async update(id: string, updateCategoryDto: UpdateCategoryDto) {
    await this.findOne(id)

    return this.categoryRepository.update(id,updateCategoryDto)
  }

  async remove(id: string) {
    await this.findOne(id)

    return this.removeOrConflict(id)
  }

  // ---- The caller's own categories ----

  async createForUser(userId: string, dto: CreateCategoryDto) {
    await this.assertTitleFree(userId, dto.title)

    return this.categoryRepository.create({ title: dto.title, userId })
  }

  findAllForUser(userId: string) {
    return this.categoryRepository.findAllForUser(userId)
  }

  /** Defaults plus the user's own, each with isDefault, for a category picker. */
  async findAvailableForUser(userId: string) {
    const categories = await this.categoryRepository.findAvailableForUser(userId)

    return categories.map((category) => ({ ...category, isDefault: category.userId === null }))
  }

  async findOneForUser(userId: string, id: string) {
    const category = await this.categoryRepository.findOneForUser(userId, id)

    if (!category) {
      throw new NotFoundException('Category not found')
    }

    return category
  }

  async updateForUser(userId: string, id: string, dto: UpdateCategoryDto) {
    await this.findOneForUser(userId, id)
    await this.assertTitleFree(userId, dto.title, id)

    return this.categoryRepository.update(id, { title: dto.title })
  }

  async removeForUser(userId: string, id: string) {
    await this.findOneForUser(userId, id)

    return this.removeOrConflict(id)
  }

  /** Throws 404 unless the category is a default or belongs to the user. */
  async assertUsableByUser(userId: string, id: string) {
    const category = await this.categoryRepository.findUsableByUser(userId, id)

    if (!category) {
      throw new NotFoundException('Category not found')
    }

    return category
  }

  private async assertTitleFree(userId: string, title: string, excludeId?: string) {
    const existing = await this.categoryRepository.findTitleConflict(userId, title, excludeId)

    if (existing) {
      throw new ConflictException(
        existing.userId === null
          ? `"${title}" is already a default category`
          : `You already have a category named "${title}"`,
      )
    }
  }

  private async removeOrConflict(id: string) {
    try {
      await this.categoryRepository.remove(id)
    } catch (error) {
      if (error instanceof QueryFailedError && (error as any).driverError?.code === FOREIGN_KEY_VIOLATION) {
        throw new ConflictException('Category is used by transactions; move or delete them first')
      }
      throw error
    }

    return { deleted: true }
  }
}
