import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity.js';
import { Notification } from './entities/notification.entity.js';
import { NotificationType } from './enums/notification-type.enum.js';

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  // id de la recoleccion, canje o entrega que origino la notificacion
  referenceId?: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
  ) {}

  // lo usan pickups y rewards, no cambiar la firma
  notify(input: NotifyInput, manager?: EntityManager): Promise<Notification> {
    const repo = manager
      ? manager.getRepository(Notification)
      : this.notificationRepository;
    const notification = repo.create({
      user: { id: input.userId },
      type: input.type,
      title: input.title,
      body: input.body,
      referenceId: input.referenceId ?? null,
    });
    return repo.save(notification);
  }

  // mas recientes primero, maximo 100
  findMine(user: User): Promise<Notification[]> {
    return this.notificationRepository.find({
      where: { user: { id: user.id } },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  countUnread(user: User): Promise<number> {
    return this.notificationRepository.count({
      where: { user: { id: user.id }, isRead: false },
    });
  }

  async markAsRead(id: string, user: User): Promise<Notification> {
    const notification = await this.notificationRepository.findOne({
      where: { id, user: { id: user.id } },
    });
    if (!notification) {
      throw new NotFoundException(`Notificación ${id} no encontrada`);
    }
    if (notification.isRead) return notification;
    notification.isRead = true;
    return this.notificationRepository.save(notification);
  }

  // devuelve cuantas se marcaron
  async markAllAsRead(user: User): Promise<number> {
    const result = await this.notificationRepository.update(
      { user: { id: user.id }, isRead: false },
      { isRead: true },
    );
    return result.affected ?? 0;
  }
}
