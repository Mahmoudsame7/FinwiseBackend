import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Category } from "./entities/category.entity";
import { ILike, IsNull, Not, Repository } from "typeorm";

/** ILIKE that matches the text literally: escapes backslash, % and _ (Postgres's default LIKE escape is a backslash). */
const exactILike = (text: string) => ILike(text.replace(/[\\%_]/g, (c) => `\\${c}`))

@Injectable()
export class CategoryRepository {
    constructor(@InjectRepository(Category) private readonly  repository: Repository<Category>){

    }

   async create(category: Partial<Category>): Promise<Category> {
        const newCategory = this.repository.create(category);

        return this.repository.save(newCategory);
    }

    /** App default categories only (userId IS NULL). */
    async findAll(): Promise<Category[]>{
        return this.repository.find({ where: { userId: IsNull() } })
    }

    /** Default category by title, case-insensitive. */
    async findByTitle(title: string): Promise<Category | null> {
        return this.repository.findOne({ where: { title: exactILike(title), userId: IsNull() } })
    }

    /** Default category by id. */
    async findOne(id:string): Promise<Category|null>{
        return this.repository.findOne({
            where : {
                id,
                userId: IsNull(),
            }
        })
    }

    /** The user's own categories. */
    async findAllForUser(userId: string): Promise<Category[]> {
        return this.repository.find({ where: { userId }, order: { title: 'ASC' } })
    }

    /** Defaults first, then the user's own, each by title. */
    async findAvailableForUser(userId: string): Promise<Category[]> {
        return this.repository
            .createQueryBuilder('category')
            .where('category.userId IS NULL OR category.userId = :userId', { userId })
            .orderBy('category.userId IS NULL', 'DESC')
            .addOrderBy('category.title', 'ASC')
            .getMany()
    }

    /** A category the user owns. */
    async findOneForUser(userId: string, id: string): Promise<Category | null> {
        return this.repository.findOne({ where: { id, userId } })
    }

    /** A category the user may put on a transaction: a default or one of their own. */
    async findUsableByUser(userId: string, id: string): Promise<Category | null> {
        return this.repository.findOne({ where: [{ id, userId: IsNull() }, { id, userId }] })
    }

    /** A default or user category with this title (case-insensitive), other than excludeId. */
    async findTitleConflict(userId: string, title: string, excludeId?: string): Promise<Category | null> {
        const idFilter = excludeId ? { id: Not(excludeId) } : {}
        return this.repository.findOne({
            where: [
                { title: exactILike(title), userId: IsNull(), ...idFilter },
                { title: exactILike(title), userId, ...idFilter },
            ],
        })
    }

     async update(id:string,category: Partial<Category>): Promise<Category> {
            const updateCategory = await this.repository.preload({
                id,
                ...category,
            });

            if (!updateCategory) {
                return null;
            }

            return this.repository.save(updateCategory);
        }

    async remove(id:string){
         return this.repository.delete({
                id,
        })
    }

}
