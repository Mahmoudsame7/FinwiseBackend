import { Injectable } from '@nestjs/common';
import { CreateRefreshTokenDto, UpdateRefreshTokenDto } from './dto/create-refresh-token.dto';
import { RefreshTokenRepository } from './refresh-token.repository';
import { RefreshRefreshTokenDto } from './dto/refresh-refresh-token.dto';
import { RefreshToken } from './entities/refresh-token.entity';


@Injectable()
export class RefreshTokenService {

  constructor(private readonly refreshTokenRepository: RefreshTokenRepository) {}

  async create(createRefreshTokenDto: CreateRefreshTokenDto) {
    // Clear the user's expired tokens so the table doesn't keep every rotated-out row.
    await this.refreshTokenRepository.deleteExpiredForUser(createRefreshTokenDto.userId);
    return this.refreshTokenRepository.create(createRefreshTokenDto);
  }

  // Deletes the token if it belongs to the user and hasn't expired. True when it did.
  async consume(userId: string, refreshToken: string): Promise<boolean> {
    return this.refreshTokenRepository.deleteValid(userId, refreshToken);
  }


  /** Logs the user out everywhere: none of their refresh tokens work any more. */
  revokeAllForUser(userId: string) {
    return this.refreshTokenRepository.deleteAllForUser(userId);
  }

  findOne(refreshToken: string) {
    return this.refreshTokenRepository.findByToken(refreshToken);
  }

  remove(token: RefreshToken) {
    this.refreshTokenRepository.remove(token);
  }
  

  findAll() {
    return `This action returns all refreshToken`;
  }

  

  update(id: number, updateRefreshTokenDto: UpdateRefreshTokenDto) {
    return `This action updates a #${id} refreshToken`;
  }

  
}
