import { FileUploaderSection } from './components/FileUploader';

export default function Home() {
	return (
		<>
			<nav className='px-4 pt-4 text-right sm:px-6 lg:px-8'>
				<a
					href='/galeria-privada'
					className='text-xs font-medium uppercase tracking-wider text-slate-500 transition hover:text-slate-800'
				>
					Ver galeria privada
				</a>
			</nav>
			<FileUploaderSection />
		</>
	);
}
