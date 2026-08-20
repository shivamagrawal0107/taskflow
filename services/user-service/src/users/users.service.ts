import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from './entities/user.entity';
import { RegisterUserDto } from './dto/register-user.dto';
import { PaginationDto } from './dto/pagination.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async create(registerUserDto: RegisterUserDto): Promise<Omit<User, 'passwordHash' | 'refreshTokenHash'>> {
    const { name, email, password, role } = registerUserDto;

    // Check if email already exists
    const existingUser = await this.usersRepository.findOne({ where: { email } });
    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const user = this.usersRepository.create({
      name,
      email,
      passwordHash,
      role,
    });

    const savedUser = await this.usersRepository.save(user);

    // Return user without sensitive data
    const { passwordHash: _, refreshTokenHash: __, ...userWithoutSecrets } = savedUser;
    return userWithoutSecrets;
  }

  async findById(id: string): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id } });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    return user;
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { email } });
  }

  async findAll(paginationDto: PaginationDto) {
    const { page = 1, limit = 10 } = paginationDto;
    const skip = (page - 1) * limit;

    const [users, total] = await this.usersRepository.findAndCount({
      skip,
      take: limit,
      order: { createdAt: 'DESC' },
    });

    // Strip passwordHash and refreshTokenHash
    const sanitizedUsers = users.map(({ passwordHash: _, refreshTokenHash: __, ...u }) => u);
    const totalPages = Math.ceil(total / limit);

    return {
      data: sanitizedUsers,
      page,
      limit,
      total,
      totalPages,
    };
  }

  async updateRefreshToken(userId: string, refreshToken: string | null): Promise<void> {
    let refreshTokenHash: string | null = null;
    if (refreshToken) {
      const salt = await bcrypt.genSalt(10);
      refreshTokenHash = await bcrypt.hash(refreshToken, salt);
    }
    await this.usersRepository.update(userId, { refreshTokenHash });
  }
}
