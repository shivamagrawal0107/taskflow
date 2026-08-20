import { IsNotEmpty, IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AssignTaskDto {
  @ApiProperty({ example: '9a9b6c7a-1234-5678-abcd-1234567890ab', description: 'The UUID of the new assignee' })
  @IsUUID('4', { message: 'assignedUserId must be a valid UUID' })
  @IsNotEmpty({ message: 'assignedUserId is required' })
  assignedUserId: string;
}
