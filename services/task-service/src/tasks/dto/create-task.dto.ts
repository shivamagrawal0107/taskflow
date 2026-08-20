import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateTaskDto {
  @ApiProperty({ example: 'Implement login API', description: 'The title of the task' })
  @IsString()
  @IsNotEmpty({ message: 'Title is required' })
  title: string;

  @ApiPropertyOptional({ example: 'Create JWT login endpoint', description: 'Detailed task description' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({ example: '9a9b6c7a-1234-5678-abcd-1234567890ab', description: 'The UUID of the user assigned to this task' })
  @IsUUID('4', { message: 'assignedUserId must be a valid UUID' })
  @IsNotEmpty({ message: 'assignedUserId is required' })
  assignedUserId: string;
}
