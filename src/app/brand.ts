import { Component } from '@angular/core';
@Component({
  selector: 'app-brand',
  template: `<div class="brand">
    <img src="/emblem.svg" alt="Эмблема Губкинского университета" />
    <div>
      <strong>ГУБКИНСКИЙ<br />УНИВЕРСИТЕТ</strong><small>Система электронных очередей</small>
    </div>
  </div>`,
})
export class Brand {}
