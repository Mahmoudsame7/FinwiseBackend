import { Injectable } from "@nestjs/common";
import { RefreshToken } from "./entities/refresh-token.entity";
import { LessThan, MoreThan, Repository } from "typeorm";
import { InjectRepository } from "@nestjs/typeorm";
import { RefreshRefreshTokenDto } from "./dto/refresh-refresh-token.dto";

@Injectable()
export class RefreshTokenRepository {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly repository: Repository<RefreshToken>,
  ) {}

  


  async create(refreshToken: Partial<RefreshToken>): Promise<RefreshToken> {
    const newRefreshToken = this.repository.create(refreshToken);
    return this.repository.save(newRefreshToken);
  }

  async findByToken(refreshToken: string): Promise<RefreshToken | null> {
    return this.repository.findOne({ where: { refreshToken } });
  }

  async deleteValid(userId: string, refreshToken: string): Promise<boolean> {
    const result = await this.repository.delete({
      userId,
      refreshToken,
      expiresAt: MoreThan(new Date()),
    });
    return (result.affected ?? 0) > 0;
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.repository.delete({ userId });
  }

  async deleteExpiredForUser(userId: string): Promise<void> {
    await this.repository.delete({ userId, expiresAt: LessThan(new Date()) });
  }

  async remove(refreshToken: RefreshToken): Promise<void> {
    await this.repository.remove(refreshToken);
  }

 
}