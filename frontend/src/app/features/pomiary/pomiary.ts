import { Component } from '@angular/core';

import { WykresPomiarow } from './wykres/wykres';

@Component({
  selector: 'app-pomiary',
  imports: [WykresPomiarow],
  templateUrl: './pomiary.html',
  styleUrl: './pomiary.scss',
})
export class Pomiary {}
