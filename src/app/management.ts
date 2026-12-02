import { Component, inject, signal, Input, OnInit } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Api, Auth, Catalog, Student, message } from './api';

type User = {
  id: number;
  firstName: string;
  lastName: string;
  middleName?: string;
  passNumber: string;
  role: string;
};
type Row = {
  id: number;
  name: string;
  detail?: string;
  subjectId?: number;
  priority?: number;
  maxPoints?: number;
};
@Component({
  selector: 'app-management',
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './management.html',
})
export class Management implements OnInit {
  @Input({ required: true }) catalog!: Catalog;
  auth = inject(Auth);
  private api = inject(Api);
  labels: Record<string, string> = {
    groups: 'Группы',
    subjects: 'Предметы',
    tasks: 'Задания',
    users: 'Пользователи',
    roles: 'Назначение заместителя',
  };
  roles = ['Admin', 'Student', 'Headman', 'SubHeadman', 'Teacher'];
  roleNames = ['Администратор', 'Студент', 'Староста', 'Заместитель старосты', 'Преподаватель'];
  tabs = ['users', 'groups', 'subjects', 'tasks'];
  tab = 'users';
  search = '';
  filter = '';
  view = 'cards';
  reverse = false;
  filterValue(row: Row) {
    if (this.tab === 'users') {
      const role = this.users.find((u) => u.id === row.id)?.role || '';
      return this.roleNames[this.roles.indexOf(role)] || role;
    }
    if (this.tab === 'tasks')
      return this.catalog.subjects.find((s) => s.id === row.subjectId)?.name || '';
    return '';
  }
  get options() {
    return [...new Set(this.rows().map((r) => this.filterValue(r)))].sort();
  }
  get visibleRows() {
    const query = this.search.trim().toLocaleLowerCase();
    return this.rows()
      .filter(
        (r) =>
          (!this.filter || this.filterValue(r) === this.filter) &&
          [r.name, r.detail].join(' ').toLocaleLowerCase().includes(query),
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'ru') * (this.reverse ? -1 : 1));
  }
  rows = signal<Row[]>([]);
  users: User[] = [];
  students: Student[] = [];
  busy = signal(false);
  error = signal('');
  notice = signal('');
  edit = false;
  id = 0;
  action = '';
  name = '';
  subjectId = 0;
  priority = 1;
  maxPoints = 100;
  firstName = '';
  lastName = '';
  middleName = '';
  passNumber = '';
  password = '';
  role = 1;
  groupId = 0;
  groupIds: number[] = [];
  get writable() {
    const r = this.auth.account()?.role;
    return (
      this.auth.admin ||
      (this.tab === 'subjects' && ['Teacher', 'Headman'].includes(r || '')) ||
      (this.tab === 'tasks' && ['Teacher', 'Headman', 'SubHeadman'].includes(r || ''))
    );
  }
  ngOnInit() {
    void this.load();
  }
  async load() {
    this.busy.set(true);
    this.error.set('');
    this.rows.set([]);
    try {
      this.catalog = await this.api.get<Catalog>('catalog');
      if (this.tab === 'users') {
        [this.users, this.students] = await Promise.all([
          this.auth.admin
            ? this.api.get<User[]>('users')
            : this.api.get<User>('users/me').then((u) => [u]),
          this.auth.admin ? this.api.get<Student[]>('students') : Promise.resolve([]),
        ]);
        const groupNames = new Map(this.catalog.groups.map((g) => [g.id, g.name]));
        const studentGroups = new Map(this.students.map((s) => [s.id, s.group]));
        const teachingGroups = new Map(
          this.catalog.teachers.map((t) => [
            t.id,
            t.groupIds
              .map((id) => groupNames.get(id))
              .filter(Boolean)
              .join(', '),
          ]),
        );
        this.rows.set(
          this.users.map((u) => ({
            id: u.id,
            name: [u.lastName, u.firstName, u.middleName].filter(Boolean).join(' '),
            detail: [
              u.passNumber,
              this.roleNames[this.roles.indexOf(u.role)],
              studentGroups.get(u.id),
              teachingGroups.get(u.id),
            ]
              .filter(Boolean)
              .join(' · '),
          })),
        );
      } else {
        const rows = await this.api.get<Row[]>(this.tab);
        this.rows.set(
          rows.map((r) => ({
            ...r,
            detail:
              this.tab === 'tasks'
                ? [
                    this.catalog.subjects.find((s) => s.id === r.subjectId)?.name,
                    'Баллы: ' + r.maxPoints,
                    'Приоритет: ' + r.priority,
                  ].join(' · ')
                : '',
          })),
        );
      }
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async select(tab: string) {
    this.search = this.filter = '';
    this.reverse = false;
    this.tab = tab;
    this.edit = false;
    this.notice.set('');
    await this.load();
  }
  begin(action: string, row?: Row) {
    this.edit = true;
    this.action = action;
    this.id = row?.id || 0;
    this.error.set('');
    this.notice.set('');
    this.name = row?.name || '';
    this.subjectId = row?.subjectId || 0;
    this.maxPoints = row?.maxPoints ?? 100;
    this.priority = row?.priority ?? 1;
    const u = this.users.find((u) => u.id === this.id);
    this.firstName = u?.firstName || '';
    this.lastName = u?.lastName || '';
    this.middleName = u?.middleName || '';
    this.password = '';
    this.passNumber = '';
    this.role = u ? this.roles.indexOf(u.role) : 1;
    this.groupId =
      this.catalog.groups.find((g) => g.name === this.students.find((s) => s.id === this.id)?.group)
        ?.id || 0;
    this.groupIds = this.catalog.teachers.find((t) => t.id === this.id)?.groupIds.slice() || [];
  }
  profileExists(kind: string, id: number) {
    return kind === 'students'
      ? this.students.some((s) => s.id === id)
      : this.catalog.teachers.some((t) => t.id === id);
  }
  async save() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      let path = this.tab + (this.id ? '/' + this.id : '');
      let body: unknown = { name: this.name.trim() };
      let method = this.id ? 'put' : 'post';
      if (this.action === 'delete') method = 'delete';
      else if (this.action === 'role') {
        path = 'users/' + this.id + '/role';
        method = 'put';
        body = { role: this.role };
      } else if (this.action.startsWith('profile-')) {
        const kind = this.action.slice(8);
        path = kind + '/' + this.id;
        method = this.profileExists(kind, this.id) ? 'put' : 'post';
        body = kind === 'students' ? { groupId: this.groupId } : { groupIds: this.groupIds };
      } else if (this.action.startsWith('remove-')) {
        path = this.action.slice(7) + '/' + this.id;
        method = 'delete';
      } else if (this.tab === 'tasks')
        body = {
          name: this.name.trim(),
          subjectId: this.subjectId,
          maxPoints: this.maxPoints,
          priority: this.priority,
        };
      else if (this.tab === 'users') {
        const details = {
          firstName: this.firstName.trim(),
          lastName: this.lastName.trim(),
          middleName: this.middleName.trim() || null,
        };
        body = this.id
          ? details
          : {
              ...details,
              passNumber: this.passNumber,
              password: this.password,
              role: this.role,
              groupId: this.groupId || null,
              teachingGroupIds: this.groupIds,
            };
      }
      if (method === 'delete') await this.api.delete(path);
      else if (method === 'put') await this.api.put(path, body);
      else await this.api.post(path, body);
      this.edit = false;
      this.password = '';
      this.notice.set('Изменения сохранены.');
      await this.load();
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
