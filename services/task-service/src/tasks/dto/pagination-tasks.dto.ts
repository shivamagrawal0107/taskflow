import { IsOptional, IsInt, Min, Max, IsEnum, IsUUID } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { TaskStatus } from '../entities/task.entity';

export class PaginationTasksDto {
  @ApiPropertyOptional({ example: 1, default: 1, description: 'Page number for list queries' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ example: 10, default: 10, description: 'Number of items per page' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 10;

  @ApiPropertyOptional({ enum: TaskStatus, description: 'Filter tasks by status' })
  @IsOptional()
  @IsEnum(TaskStatus, { message: 'Status must be TODO, IN_PROGRESS, or DONE' })
  status?: TaskStatus;

  @ApiPropertyOptional({ example: '9a9b6c7a-1234-5678-abcd-1234567890ab', description: 'Filter tasks by assignee ID' })
  @IsOptional()
  @IsUUID('4', { message: 'assignedUserId must be a valid UUID' })
  assignedUserId?: string;
}
